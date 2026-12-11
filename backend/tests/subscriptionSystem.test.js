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

test('default plans do not invent Reva Pro price/duration/benefits and lock Reva Premium as Coming Soon', async () => {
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
    assert.equal(free.isFree, true);
    assert.equal(free.isActive, true);

    assert.equal(pro.priceNgn, null);
    assert.equal(pro.durationDays, null);
    assert.deepEqual(pro.benefits, []);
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
