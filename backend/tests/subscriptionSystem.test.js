const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const paystackService = require('../src/services/paystackService');
const ledgerStore = require('../src/utils/ledgerStore');
const subscriptionStore = require('../src/utils/subscriptionStore');
const { supabaseAdmin } = require('../src/config/supabase');
const subscriptionController = require('../src/controllers/subscriptionController');
const artistController = require('../src/controllers/artistController');
const financeController = require('../src/controllers/financeController');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(key, val) {
      this.headers[key] = val;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    }
  };
}

function createIsolatedStoreDir() {
  const prevDir = process.env.ARTREVA_APP_STORE_DIR;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'artreva-sub-test-'));
  process.env.ARTREVA_APP_STORE_DIR = tempDir;
  return { prevDir, tempDir };
}

function cleanupIsolatedStoreDir({ prevDir, tempDir }) {
  if (prevDir === undefined) {
    delete process.env.ARTREVA_APP_STORE_DIR;
  } else {
    process.env.ARTREVA_APP_STORE_DIR = prevDir;
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
}

const adminController = require('../src/controllers/adminController');
const commissionController = require('../src/controllers/commissionController');
const { readJson, writeJson, sanitizeKey } = require('../src/utils/appStore');

test('default plans configure Free (10/1/5%), Reva Pro (25/3/3% monthly, editable price), and Reva Premium Coming Soon', async () => {
  const storeEnv = createIsolatedStoreDir();
  try {
    const plansRes = createMockRes();
    await subscriptionController.getPublicPlans({}, plansRes);
    assert.equal(plansRes.statusCode, 200);
    assert.equal(plansRes.body.success, true);

    const plans = plansRes.body.plans;
    assert.equal(plans.length, 3);

    const free = plans.find(p => p.slug === 'free');
    const pro = plans.find(p => p.slug === 'reva_pro');
    const premium = plans.find(p => p.slug === 'reva_premium');

    assert.equal(free.priceNgn, 0);
    assert.equal(free.durationDays, null);
    assert.equal(free.isFree, true);
    assert.equal(free.isActive, true);
    assert.equal(free.permissions.maxPortfolioWorks, 10);
    assert.equal(free.permissions.maxActiveCommissions, 1);
    assert.equal(free.permissions.commissionRatePercent, 5);

    assert.equal(pro.priceNgn, null);
    assert.equal(pro.durationDays, 30);
    assert.equal(pro.billingInterval, 'monthly');
    assert.equal(pro.permissions.maxPortfolioWorks, 25);
    assert.equal(pro.permissions.maxActiveCommissions, 3);
    assert.equal(pro.permissions.commissionRatePercent, 3);
    assert.equal(pro.isConfigured, false);

    assert.equal(premium.comingSoon, true);
    assert.equal(premium.isLaunched, false);
    assert.equal(premium.isActive, false);
    assert.equal(
      premium.comingSoonMessage,
      "We're preparing an exclusive experience for our artists. Reva Premium is coming soon."
    );
  } finally {
    cleanupIsolatedStoreDir(storeEnv);
  }
});

test('artist subscription lifecycle, Paystack verification, webhooks, permissions, and wallet isolation work end-to-end', async () => {
  const storeEnv = createIsolatedStoreDir();
  const origFrom = supabaseAdmin.from;
  const origInitTx = paystackService.initializeTransaction;
  const origVerifyTx = paystackService.verifyTransaction;
  const origVerifySig = paystackService.verifyWebhookSignature;
  const origIsConfigured = paystackService.isConfigured;
  const origGetStatus = paystackService.getProviderStatus;

  const testUserId = 'sub-artist-user-001';
  const testArtistId = 'sub-artist-001';
  const mockPortfolio = [];
  const mockArtist = {
    id: testArtistId,
    user_id: testUserId,
    artist_name: 'Chidi Studio',
    account_name: 'Chidi Okonkwo',
    application_status: 'approved',
    is_available: true,
    portfolio_files: mockPortfolio
  };

  try {

    supabaseAdmin.from = (table) => {
      if (table === 'artists') {
        return {
          _singleMode: false,
          select() { return this; },
          eq() { return this; },
          order() { return this; },
          in() { return this; },
          single() { return Promise.resolve({ data: { ...mockArtist, portfolio_files: [...mockPortfolio] }, error: null }); },
          then(resolve) {
            return Promise.resolve({ data: [{ ...mockArtist, portfolio_files: [...mockPortfolio] }], error: null }).then(resolve);
          }
        };
      }
      if (table === 'portfolio_files') {
        return {
          _filters: {},
          select() { return this; },
          eq(col, val) { this._filters[col] = val; return this; },
          insert(rows) {
            const arr = Array.isArray(rows) ? rows : [rows];
            arr.forEach(r => mockPortfolio.push({ id: `pf-${mockPortfolio.length + 1}`, ...r }));
            return {
              select: () => ({
                single: async () => ({ data: mockPortfolio[mockPortfolio.length - 1], error: null })
              })
            };
          },
          then(resolve) {
            return Promise.resolve({ data: [...mockPortfolio], error: null }).then(resolve);
          }
        };
      }
      if (table === 'user_profiles') {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: [{ id: testUserId, full_name: 'Chidi Okonkwo', role: 'artist' }], error: null }); }
        };
      }
      return origFrom.call(supabaseAdmin, table);
    };

    const reqArtist = {
      user: {
        id: testUserId,
        email: 'chidi@example.com',
        role: 'artist',
        user_metadata: { full_name: 'Chidi Okonkwo' }
      },
      headers: { origin: 'http://localhost:3000' },
      protocol: 'http',
      get: () => 'localhost:3000'
    };

    // Seed an existing earnings wallet balance to ensure subscription payments do not touch commission/withdrawal wallets
    await ledgerStore.ensureArtistWallet(testArtistId, testUserId, 'Chidi Studio');
    await ledgerStore.mutateArtistWallet(testArtistId, (w) => {
      w.pendingEarnings = 25000;
      w.availableBalance = 40000;
      w.totalEarnings = 65000;
      return w;
    });

    // 1. Approved artist selects Free Plan
    const freeRes = createMockRes();
    await subscriptionController.selectFreePlan(reqArtist, freeRes);
    assert.equal(freeRes.statusCode, 200);
    assert.equal(freeRes.body.subscription.planSlug, 'free');

    // 2. Unconfigured Reva Pro checkout is blocked; Reva Premium checkout & admin assignment are blocked
    const unconfRes = createMockRes();
    await subscriptionController.initializeSubscriptionCheckout({ ...reqArtist, body: { planSlug: 'reva_pro' } }, unconfRes);
    assert.equal(unconfRes.statusCode, 400);
    assert.equal(unconfRes.body.code, 'PLAN_NOT_CONFIGURED');

    const premRes = createMockRes();
    await subscriptionController.initializeSubscriptionCheckout({ ...reqArtist, body: { planSlug: 'reva_premium' } }, premRes);
    assert.equal(premRes.statusCode, 403);
    assert.equal(premRes.body.code, 'REVA_PREMIUM_COMING_SOON');

    const adminPremAssign = createMockRes();
    await subscriptionController.adminAssignArtistPlan(
      { admin: { id: 'admin-1' }, params: { artistId: testArtistId }, body: { planSlug: 'reva_premium' } },
      adminPremAssign
    );
    assert.equal(adminPremAssign.statusCode, 403);
    assert.equal(adminPremAssign.body.code, 'REVA_PREMIUM_NOT_LAUNCHED');

    // 3. Admin configures Free limits (max 1 portfolio work, no video) and Reva Pro pricing/duration/benefits
    const updFreeRes = createMockRes();
    await subscriptionController.adminUpdatePlan(
      {
        admin: { id: 'admin-1' },
        params: { slug: 'free' },
        body: {
          description: 'Starter Free studio plan',
          benefits: ['Public artist profile'],
          limitations: ['Maximum 1 portfolio work', 'Image uploads only'],
          permissions: { maxPortfolioWorks: 1, maxActiveCommissions: 2, allowVideoUploads: false, priorityVisibility: false },
          isActive: true
        }
      },
      updFreeRes
    );
    assert.equal(updFreeRes.statusCode, 200);

    const updProRes = createMockRes();
    await subscriptionController.adminUpdatePlan(
      {
        admin: { id: 'admin-1' },
        params: { slug: 'reva_pro' },
        body: {
          description: 'Pro studio tools for growing artists',
          priceNgn: 15000,
          durationDays: 30,
          benefits: ['Unlimited portfolio uploads', 'Video portfolio uploads', 'Priority directory placement'],
          limitations: [],
          permissions: { maxPortfolioWorks: null, maxActiveCommissions: null, allowVideoUploads: true, priorityVisibility: true },
          isActive: true
        }
      },
      updProRes
    );
    assert.equal(updProRes.statusCode, 200);
    assert.equal(updProRes.body.plan.priceNgn, 15000);
    assert.equal(updProRes.body.plan.durationDays, 30);
    assert.equal(updProRes.body.plan.isConfigured, true);

    // 4. Server-side permission enforcement on Free plan
    //    4a. Video upload blocked on Free
    const videoFailRes = createMockRes();
    await artistController.uploadArtistWork(
      {
        user: reqArtist.user,
        file: {
          originalname: 'reel.mp4',
          mimetype: 'video/mp4',
          size: 1024,
          buffer: Buffer.from('fake-video')
        },
        body: { category: 'Portraits', size: 'A3', description: 'Charcoal process reel' }
      },
      videoFailRes
    );
    assert.equal(videoFailRes.statusCode, 403);
    assert.equal(videoFailRes.body.code, 'SUBSCRIPTION_VIDEO_RESTRICTED');

    //    4b. Seed 1 image in mockPortfolio -> 2nd image upload blocked by maxPortfolioWorks: 1
    mockPortfolio.push({
      id: 'pf-existing-1',
      artist_id: testArtistId,
      file_path: '/uploads/work-1.jpg',
      file_type: 'image'
    });
    const limitFailRes = createMockRes();
    await artistController.uploadArtistWork(
      {
        user: reqArtist.user,
        file: {
          originalname: 'portrait2.jpg',
          mimetype: 'image/jpeg',
          size: 1024,
          buffer: Buffer.from('fake-img')
        },
        body: { category: 'Portraits', size: 'A3', description: 'Second portrait' }
      },
      limitFailRes
    );
    assert.equal(limitFailRes.statusCode, 403);
    assert.equal(limitFailRes.body.code, 'SUBSCRIPTION_PORTFOLIO_LIMIT');

    // 5. Artist initializes Paystack Checkout for Reva Pro (amount comes strictly from server plan)
    paystackService.isConfigured = () => true;
    paystackService.getProviderStatus = () => ({ configured: true, mode: 'test', provider: 'Paystack' });
    let capturedCheckoutArgs = null;
    paystackService.initializeTransaction = async (args) => {
      capturedCheckoutArgs = args;
      return {
        ok: true,
        configured: true,
        data: {
          authorizationUrl: `https://checkout.paystack.com/test-${args.reference}`,
          accessCode: 'ac_test_sub',
          reference: args.reference
        }
      };
    };

    const checkoutRes = createMockRes();
    await subscriptionController.initializeSubscriptionCheckout(
      { ...reqArtist, body: { planSlug: 'reva_pro', priceNgn: 1 } }, // tampering priceNgn ignored
      checkoutRes
    );
    assert.equal(checkoutRes.statusCode, 200);
    assert.equal(checkoutRes.body.amountNgn, 15000);
    assert.equal(capturedCheckoutArgs.amountNgn, 15000);
    assert.match(checkoutRes.body.paymentReference, /^ART-SUB-/);
    const subRef = checkoutRes.body.paymentReference;

    // 6. Reject amount tampering on Paystack verify
    paystackService.verifyTransaction = async (ref) => ({
      ok: true,
      configured: true,
      data: {
        id: 901,
        reference: ref,
        status: 'success',
        currency: 'NGN',
        amount: 100 * 100, // mismatched amount
        channel: 'card'
      }
    });
    const mismatchRes = createMockRes();
    await subscriptionController.verifyMySubscriptionPayment({ ...reqArtist, params: { reference: subRef } }, mismatchRes);
    assert.equal(mismatchRes.statusCode, 400);

    // 7. Webhook verification confirms payment and activates Reva Pro (and subsequent verify is idempotent)
    paystackService.verifyWebhookSignature = () => ({ valid: true });
    const webhookRes = createMockRes();
    await financeController.handlePaystackWebhook(
      {
        headers: { 'x-paystack-signature': 'valid' },
        rawBody: '{}',
        body: {
          event: 'charge.success',
          data: {
            id: 902,
            reference: subRef,
            status: 'success',
            currency: 'NGN',
            amount: 15000 * 100,
            channel: 'card',
            paid_at: '2026-12-11T10:00:00.000Z',
            metadata: { paymentPurpose: 'artist_subscription' }
          }
        }
      },
      webhookRes
    );
    assert.equal(webhookRes.statusCode, 200);
    assert.equal(webhookRes.body.success, true);

    paystackService.verifyTransaction = async (ref) => ({
      ok: true,
      configured: true,
      data: {
        id: 902,
        reference: ref,
        status: 'success',
        currency: 'NGN',
        amount: 15000 * 100,
        channel: 'card',
        paid_at: '2026-12-11T10:00:00.000Z'
      }
    });
    const verifyRes = createMockRes();
    await subscriptionController.verifyMySubscriptionPayment({ ...reqArtist, params: { reference: subRef } }, verifyRes);
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.alreadyConfirmed, true);
    assert.equal(verifyRes.body.subscription.planSlug, 'reva_pro');
    assert.equal(verifyRes.body.subscription.status, 'active');
    assert.ok(verifyRes.body.subscription.expiryDate);

    // 8. Permissions now updated on server (unlimited portfolio & video allowed)
    const meRes = createMockRes();
    await subscriptionController.getMySubscription(reqArtist, meRes);
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.body.effectiveTier, 'reva_pro');
    assert.equal(meRes.body.permissions.allowVideoUploads, true);
    assert.equal(meRes.body.permissions.maxPortfolioWorks, null);
    assert.equal(meRes.body.paymentHistory.length, 1);
    assert.equal(meRes.body.paymentHistory[0].status, 'confirmed');

    // 9. Artist cancels and reactivates Reva Pro renewal
    const cancelRes = createMockRes();
    await subscriptionController.cancelMySubscription(reqArtist, cancelRes);
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.body.subscription.cancelAtPeriodEnd, true);
    assert.equal(cancelRes.body.subscription.autoRenew, false);

    const reactivateRes = createMockRes();
    await subscriptionController.reactivateMySubscription(reqArtist, reactivateRes);
    assert.equal(reactivateRes.statusCode, 200);
    assert.equal(reactivateRes.body.subscription.cancelAtPeriodEnd, false);
    assert.equal(reactivateRes.body.subscription.autoRenew, true);

    // 10. Commission/withdrawal wallet balances remain completely untouched
    const walletAfter = await ledgerStore.ensureArtistWallet(testArtistId, testUserId);
    assert.equal(walletAfter.pendingEarnings, 25000);
    assert.equal(walletAfter.availableBalance, 40000);
    assert.equal(walletAfter.totalEarnings, 65000);
  } finally {
    supabaseAdmin.from = origFrom;
    paystackService.initializeTransaction = origInitTx;
    paystackService.verifyTransaction = origVerifyTx;
    paystackService.verifyWebhookSignature = origVerifySig;
    paystackService.isConfigured = origIsConfigured;
    paystackService.getProviderStatus = origGetStatus;
    cleanupIsolatedStoreDir(storeEnv);
  }
});

test('approval activates one-month Reva Pro trial, shows welcome popup once, enforces 25/3/3%, and auto-downgrades safely on expiry', async () => {
  const storeEnv = createIsolatedStoreDir();
  const origFrom = supabaseAdmin.from;
  const origAuthAdmin = supabaseAdmin.auth.admin;

  const artistId = 'trial-artist-001';
  const userId = 'trial-user-001';
  const portfolioWorks = Array.from({ length: 12 }, (_, idx) => ({
    id: `pf-trial-${idx + 1}`,
    artist_id: artistId,
    file_path: `/uploads/w${idx + 1}.jpg`,
    file_type: 'image'
  }));
  const mockArtist = {
    id: artistId,
    user_id: userId,
    artist_name: 'Adaobi Art',
    account_name: 'Adaobi Eze',
    application_status: 'pending',
    is_available: true,
    portfolio_files: portfolioWorks
  };

  try {
    supabaseAdmin.from = (table) => {
      if (table === 'artists') {
        return {
          select() { return this; },
          update(patch) {
            Object.assign(mockArtist, patch);
            return this;
          },
          eq() { return this; },
          order() { return this; },
          single() { return Promise.resolve({ data: { ...mockArtist, portfolio_files: [...portfolioWorks] }, error: null }); },
          then(resolve) {
            return Promise.resolve({ data: [{ ...mockArtist, portfolio_files: [...portfolioWorks] }], error: null }).then(resolve);
          }
        };
      }
      if (table === 'user_profiles') {
        return {
          update() { return { eq: async () => ({ error: null }) }; },
          select() { return this; },
          in() { return Promise.resolve({ data: [], error: null }); }
        };
      }
      if (table === 'messages') {
        return { insert: async () => ({ error: null }) };
      }
      return origFrom.call(supabaseAdmin, table);
    };
    supabaseAdmin.auth.admin = {
      getUserById: async () => ({ data: { user: { id: userId, user_metadata: {} } }, error: null }),
      updateUserById: async () => ({ error: null })
    };

    // 1. Admin approves artist -> activates 1-month Reva Pro trial once
    const approveRes = createMockRes();
    await adminController.approveArtistApplication(
      { admin: { id: 'admin-1' }, params: { id: artistId } },
      approveRes
    );
    assert.equal(approveRes.statusCode, 200);
    assert.equal(approveRes.body.trialActivated, true);
    assert.equal(approveRes.body.subscription.planSlug, 'reva_pro');
    assert.equal(approveRes.body.subscription.status, 'trialing');
    assert.equal(approveRes.body.subscription.isTrial, true);
    assert.equal(approveRes.body.subscription.trialUsed, true);

    const reqArtist = {
      user: { id: userId, email: 'adaobi@example.com', role: 'artist', user_metadata: { full_name: 'Adaobi Eze' } }
    };

    // 2. First dashboard access sees welcome popup flag + 30 days remaining + 25/3/3% limits
    const firstMeRes = createMockRes();
    await subscriptionController.getMySubscription(reqArtist, firstMeRes);
    assert.equal(firstMeRes.statusCode, 200);
    assert.equal(firstMeRes.body.isTrial, true);
    assert.equal(firstMeRes.body.shouldShowTrialWelcomePopup, true);
    assert.ok(firstMeRes.body.trialDaysRemaining >= 29 && firstMeRes.body.trialDaysRemaining <= 30);
    assert.equal(firstMeRes.body.commissionRatePercent, 3);
    assert.equal(firstMeRes.body.permissions.maxPortfolioWorks, 25);
    assert.equal(firstMeRes.body.permissions.maxActiveCommissions, 3);

    // 3. Acknowledge welcome popup -> never shown again
    const ackRes = createMockRes();
    await subscriptionController.acknowledgeTrialWelcome(reqArtist, ackRes);
    assert.equal(ackRes.statusCode, 200);
    assert.ok(ackRes.body.subscription.trialWelcomeAcknowledgedAt);

    const secondMeRes = createMockRes();
    await subscriptionController.getMySubscription(reqArtist, secondMeRes);
    assert.equal(secondMeRes.body.shouldShowTrialWelcomePopup, false);

    // 4. Repeat approval never grants a second trial
    const secondApprove = await subscriptionStore.activateApprovalTrialOrDefault(artistId, userId, 'admin-1');
    assert.equal(secondApprove.activatedTrial, false);
    assert.equal(secondApprove.preserved, true);

    // 5. Seed 2 active commissions & 1 pending commission (allowed under trial max 3; 2 active + accepting 3rd works? Let's test after expiry too)
    await writeJson('commissions/all.json', {
      items: [
        { id: 'c1', artist_id: artistId, artist_user_id: userId, client_id: 'u1', status: 'in-progress', created_at: '2026-12-01T00:00:00Z' },
        { id: 'c2', artist_id: artistId, artist_user_id: userId, client_id: 'u2', status: 'accepted', created_at: '2026-12-02T00:00:00Z' },
        { id: 'c3', artist_id: artistId, artist_user_id: userId, client_id: 'u3', status: 'pending', created_at: '2026-12-03T00:00:00Z' }
      ]
    });

    const commRateDuringTrialRes = createMockRes();
    await commissionController.getArtistCommissions(reqArtist, commRateDuringTrialRes);
    assert.equal(commRateDuringTrialRes.statusCode, 200);
    assert.equal(commRateDuringTrialRes.body.commissionRatePercent, 3);

    // 6. Expire the trial -> auto-downgrades to Free (10 uploads, 1 active order, 5% commission)
    //    without deleting existing 12 artworks or interrupting the 2 existing active orders
    const subsData = await readJson('subscriptions/artists.json', { subscriptions: {} });
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
    subsData.subscriptions[artistId].expiryDate = pastIso;
    subsData.subscriptions[artistId].trialExpiryDate = pastIso;
    await writeJson('subscriptions/artists.json', subsData);

    const afterExpiryMe = createMockRes();
    await subscriptionController.getMySubscription(reqArtist, afterExpiryMe);
    assert.equal(afterExpiryMe.statusCode, 200);
    assert.equal(afterExpiryMe.body.effectiveTier, 'free');
    assert.equal(afterExpiryMe.body.isTrial, false);
    assert.equal(afterExpiryMe.body.subscription.planSlug, 'free');
    assert.equal(afterExpiryMe.body.subscription.trialUsed, true);
    assert.ok(afterExpiryMe.body.subscription.downgradedFromTrialAt);
    assert.equal(afterExpiryMe.body.commissionRatePercent, 5);
    assert.equal(afterExpiryMe.body.permissions.maxPortfolioWorks, 10);
    assert.equal(afterExpiryMe.body.permissions.maxActiveCommissions, 1);

    // Existing 12 artworks untouched; existing 2 active commissions untouched
    assert.equal(portfolioWorks.length, 12);
    const commAfterExpiry = await readJson('commissions/all.json', { items: [] });
    assert.equal(commAfterExpiry.items.filter(c => c.status === 'in-progress' || c.status === 'accepted').length, 2);

    // New upload blocked by Free limit (12 >= 10)
    const uploadBlockedRes = createMockRes();
    await artistController.uploadArtistWork(
      {
        user: reqArtist.user,
        file: { originalname: 'extra.jpg', mimetype: 'image/jpeg', size: 512, buffer: Buffer.from('img') },
        body: { category: 'Portraits', size: 'A4', description: 'Blocked upload' }
      },
      uploadBlockedRes
    );
    assert.equal(uploadBlockedRes.statusCode, 403);
    assert.equal(uploadBlockedRes.body.code, 'SUBSCRIPTION_PORTFOLIO_LIMIT');

    // Accepting a NEW pending commission blocked by Free limit (2 active >= 1)
    const acceptBlockedRes = createMockRes();
    await commissionController.updateCommissionStatus(
      { user: reqArtist.user, params: { id: 'c3' }, body: { status: 'accepted' } },
      acceptBlockedRes
    );
    assert.equal(acceptBlockedRes.statusCode, 403);
    assert.equal(acceptBlockedRes.body.code, 'SUBSCRIPTION_COMMISSION_LIMIT');

    // Notification inviting artist to subscribe to Reva Pro was saved, and NO payments were auto-created
    const notifs = await readJson(`notifications/${sanitizeKey(userId)}.json`, { items: [] });
    assert.ok(notifs.items.some(n => n.type === 'subscription_trial_ended'));
    const payments = await subscriptionStore.getAllSubscriptionPayments();
    assert.equal(payments.length, 0);
  } finally {
    supabaseAdmin.from = origFrom;
    supabaseAdmin.auth.admin = origAuthAdmin;
    cleanupIsolatedStoreDir(storeEnv);
  }
});

test('subscribing during active trial transitions smoothly to paid Reva Pro and preserves remaining trial days, and admin trial settings apply to new approvals', async () => {
  const storeEnv = createIsolatedStoreDir();
  const origIsConfigured = paystackService.isConfigured;
  const origVerifyTx = paystackService.verifyTransaction;

  try {
    // 1. Admin configures monthly Reva Pro price (₦12,000) and custom trial duration (21 days)
    const updProRes = createMockRes();
    await subscriptionController.adminUpdatePlan(
      {
        admin: { id: 'admin-1' },
        params: { slug: 'reva_pro' },
        body: { priceNgn: 12000, durationDays: 30, commissionRatePercent: 3 }
      },
      updProRes
    );
    assert.equal(updProRes.statusCode, 200);

    const setRes = createMockRes();
    await subscriptionController.adminUpdateSettings(
      {
        admin: { id: 'admin-1' },
        body: { trialEnabled: true, trialDurationDays: 21 }
      },
      setRes
    );
    assert.equal(setRes.statusCode, 200);
    assert.equal(setRes.body.settings.trialDurationDays, 21);

    const artistId = 'smooth-artist-1';
    const userId = 'smooth-user-1';
    const trialStart = await subscriptionStore.activateApprovalTrialOrDefault(artistId, userId, 'admin-1');
    assert.equal(trialStart.activatedTrial, true);
    const trialExpiryMs = new Date(trialStart.subscription.expiryDate).getTime();

    // 2. Artist subscribes to Reva Pro while trial is still active
    const proPlan = await subscriptionStore.getPlanBySlug('reva_pro');
    const payRef = 'ART-SUB-TRIAL-UPGRADE-1';
    await subscriptionStore.mutateSubscriptionPayments(async (list) => {
      list.unshift({
        id: 'pay-1',
        reference: payRef,
        artistId,
        userId,
        artistName: 'Test Artist',
        artistEmail: 'test@example.com',
        planId: proPlan.id,
        planSlug: 'reva_pro',
        planName: 'Reva Pro',
        durationDays: 30,
        amountNgn: 12000,
        currency: 'NGN',
        status: 'awaiting_paystack_confirmation',
        createdAt: new Date().toISOString()
      });
    });

    const confirmed = await subscriptionController.confirmSubscriptionPaystackPayment(
      payRef,
      { id: 555, status: 'success', currency: 'NGN', amount: 12000 * 100, channel: 'card' },
      'artist_verify'
    );
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.subscription.status, 'active');
    assert.equal(confirmed.subscription.isTrial, false);
    assert.equal(confirmed.subscription.trialUsed, true);
    // Paid expiry extends beyond the remaining trial expiry date (+30d on top of remaining 21d)
    const paidExpiryMs = new Date(confirmed.subscription.expiryDate).getTime();
    assert.ok(paidExpiryMs >= trialExpiryMs + 29 * 86400000);

    // 3. Disabling trial in Admin assigns Free on new artist approval
    await subscriptionStore.updateSettings({ trialEnabled: false }, 'admin-1');
    const freeOnlyRes = await subscriptionStore.activateApprovalTrialOrDefault('no-trial-artist', 'no-trial-user', 'admin-1');
    assert.equal(freeOnlyRes.activatedTrial, false);
    assert.equal(freeOnlyRes.subscription.planSlug, 'free');
    assert.equal(freeOnlyRes.subscription.isTrial, false);
  } finally {
    paystackService.isConfigured = origIsConfigured;
    paystackService.verifyTransaction = origVerifyTx;
    cleanupIsolatedStoreDir(storeEnv);
  }
});
