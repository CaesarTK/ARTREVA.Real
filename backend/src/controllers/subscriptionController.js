const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const ledgerStore = require('../utils/ledgerStore');
const paystackService = require('../services/paystackService');
const subscriptionStore = require('../utils/subscriptionStore');

function getRequestOrigin(req) {
  const configured = String(process.env.FRONTEND_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const originHeader = String(req.headers.origin || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/.+/i.test(originHeader)) return originHeader;
  const host = req.get('host');
  return host ? `${req.protocol || 'http'}://${host}` : '';
}

async function resolveArtistForUser(userId) {
  if (!userId) return null;
  const { data: rows } = await supabaseAdmin
    .from('artists')
    .select('*, portfolio_files(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  const list = Array.isArray(rows) ? rows : [];
  return list.find(a => a.application_status === 'approved') || list[0] || null;
}

async function pushSubscriptionNotification(userId, entry) {
  if (!userId) return;
  try {
    const notifKey = `notifications/${sanitizeKey(userId)}.json`;
    const cur = await readJson(notifKey, { items: [] });
    const items = Array.isArray(cur?.items) ? cur.items : [];
    if (items.some(i => i.id === entry.id)) return;
    items.unshift(entry);
    await writeJson(notifKey, { ...(cur || {}), items: items.slice(0, 120) });
  } catch (_err) {}
}

async function getArtistUsageStats(artist) {
  if (!artist) {
    return { portfolioWorksCount: 0, activeCommissionsCount: 0 };
  }

  const portfolioWorksCount = Array.isArray(artist.portfolio_files) ? artist.portfolio_files.length : 0;
  const commStore = await readJson('commissions/all.json', { items: [] });
  const activeStatuses = new Set(['pending', 'accepted', 'in-progress', 'review', 'revision']);
  const activeCommissionsCount = (Array.isArray(commStore?.items) ? commStore.items : [])
    .filter(c => (c.artist_id === artist.id || c.artist_user_id === artist.user_id) && activeStatuses.has(c.status))
    .length;

  return { portfolioWorksCount, activeCommissionsCount };
}

/**
 * Idempotent Paystack subscription payment confirmation called from:
 *   1. GET /api/subscriptions/payments/verify/:reference
 *   2. POST /api/payments/webhook (charge.success)
 *   3. POST /api/admin/subscriptions/payments/:reference/verify
 */
async function confirmSubscriptionPaystackPayment(paymentRef, paystackTxData, source = 'paystack_verify') {
  return ledgerStore.withKeyLock(`sub_pay_${paymentRef}`, async () => {
    const txStatus = String(paystackTxData?.status || '').toLowerCase();
    if (txStatus !== 'success') {
      return {
        ok: false,
        code: 'PAYMENT_NOT_SUCCESSFUL',
        message: `Paystack transaction status is "${paystackTxData?.status || 'unknown'}"`
      };
    }

    const txCurrency = String(paystackTxData?.currency || 'NGN').toUpperCase();
    if (txCurrency !== 'NGN') {
      return {
        ok: false,
        code: 'CURRENCY_MISMATCH',
        message: `Unexpected transaction currency: ${txCurrency}`
      };
    }

    let targetPayment = null;
    let alreadyConfirmed = false;

    const payments = await subscriptionStore.getAllSubscriptionPayments();
    const existingPayment = payments.find(p => p.reference === paymentRef);
    if (!existingPayment) {
      return { ok: false, code: 'PAYMENT_NOT_FOUND', message: 'Subscription payment record not found' };
    }

    if (existingPayment.status === 'confirmed') {
      const subscription = await subscriptionStore.getArtistSubscription(existingPayment.artistId, {
        autoAssignFree: false,
        userId: existingPayment.userId
      });
      return { ok: true, duplicate: true, payment: existingPayment, subscription };
    }

    const expectedKobo = Math.round(Number(existingPayment.amountNgn) * 100);
    const paidKobo = Math.round(Number(paystackTxData?.amount || 0));
    if (!Number.isFinite(paidKobo) || paidKobo !== expectedKobo) {
      throw new Error('SUBSCRIPTION_AMOUNT_MISMATCH');
    }

    const plan = await subscriptionStore.getPlanBySlug(existingPayment.planSlug);
    if (!plan || plan.isFree || (plan.slug === 'reva_premium' && (!plan.isLaunched || plan.comingSoon))) {
      return {
        ok: false,
        code: 'PLAN_UNAVAILABLE',
        message: 'Subscription plan is no longer available for activation.'
      };
    }

    const activation = await subscriptionStore.activateOrExtendPaidSubscription({
      artistId: existingPayment.artistId,
      userId: existingPayment.userId,
      plan,
      paymentReference: existingPayment.reference,
      source
    });

    await subscriptionStore.mutateSubscriptionPayments(async (list) => {
      const idx = list.findIndex(p => p.reference === paymentRef);
      if (idx === -1) return;
      if (list[idx].status === 'confirmed') {
        alreadyConfirmed = true;
        targetPayment = list[idx];
        return;
      }

      list[idx] = {
        ...list[idx],
        status: 'confirmed',
        providerName: 'Paystack',
        paystackTransactionId: paystackTxData?.id ? String(paystackTxData.id) : null,
        paystackChannel: paystackTxData?.channel || null,
        confirmedVia: source,
        paidAt: paystackTxData?.paid_at || new Date().toISOString(),
        periodStart: activation.periodStart,
        periodEnd: activation.periodEnd,
        updatedAt: new Date().toISOString()
      };
      targetPayment = list[idx];
    });

    if (!targetPayment) {
      return { ok: false, code: 'PAYMENT_NOT_FOUND', message: 'Subscription payment record not found' };
    }
    if (alreadyConfirmed) {
      return { ok: true, duplicate: true, payment: targetPayment, subscription: activation.subscription };
    }

    await ledgerStore.appendAuditLog({
      action: 'artist_subscription_payment_confirmed',
      actorId: source,
      actorRole: 'provider',
      artistId: targetPayment.artistId,
      reference: targetPayment.reference,
      amountNgn: targetPayment.amountNgn,
      details: {
        planSlug: targetPayment.planSlug,
        planName: targetPayment.planName,
        paystackTransactionId: targetPayment.paystackTransactionId,
        channel: targetPayment.paystackChannel,
        expiryDate: activation.subscription?.expiryDate || null
      }
    });

    await pushSubscriptionNotification(targetPayment.userId, {
      id: `sub_conf_${targetPayment.reference}`,
      type: 'subscription_activated',
      title: `${plan.name} Subscription Active`,
      body: `Your ${plan.name} subscription payment (₦${Number(targetPayment.amountNgn).toLocaleString()}) was verified via Paystack. Active until ${new Date(activation.subscription.expiryDate).toLocaleDateString()}.`,
      reference: targetPayment.reference,
      created_at: new Date().toISOString()
    });

    return {
      ok: true,
      duplicate: false,
      payment: targetPayment,
      subscription: activation.subscription
    };
  });
}

// ==================== PUBLIC & ARTIST ENDPOINTS ====================

// @desc    List available subscription plans (Free, Reva Pro, Reva Premium)
// @route   GET /api/subscriptions/plans
// @access  Public
exports.getPublicPlans = async (_req, res) => {
  try {
    const plans = await subscriptionStore.getAllPlans();
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      plans
    });
  } catch (error) {
    console.error('Get subscription plans error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to load subscription plans'
    });
  }
};

// @desc    Get signed-in artist's subscription status, plans, usage, and payment history
// @route   GET /api/subscriptions/me
// @access  Private (Artist)
exports.getMySubscription = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can access artist subscriptions.'
      });
    }

    const [context, plans, settings, allPayments, usage] = await Promise.all([
      subscriptionStore.getArtistEffectiveContext(artist.id, req.user.id),
      subscriptionStore.getAllPlans(),
      subscriptionStore.getSettings(),
      subscriptionStore.getAllSubscriptionPayments(),
      getArtistUsageStats(artist)
    ]);

    const paymentHistory = allPayments
      .filter(p => p.artistId === artist.id || p.userId === req.user.id)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      subscription: context.subscription,
      activePlan: context.activePlan,
      effectiveTier: context.effectiveTier,
      isTrial: context.isTrial,
      trialDaysRemaining: context.trialDaysRemaining,
      trialStartDate: context.trialStartDate,
      trialExpiryDate: context.trialExpiryDate,
      shouldShowTrialWelcomePopup: context.shouldShowTrialWelcomePopup,
      commissionRatePercent: context.commissionRatePercent,
      permissions: context.permissions,
      usage,
      plans,
      settings: {
        allowSelfDowngrade: settings.allowSelfDowngrade,
        renewalReminderDays: settings.renewalReminderDays,
        gracePeriodDays: settings.gracePeriodDays,
        trialEnabled: settings.trialEnabled,
        trialDurationDays: settings.trialDurationDays
      },
      paymentHistory,
      providerStatus: paystackService.getProviderStatus()
    });
  } catch (error) {
    console.error('Get my subscription error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to load your subscription details'
    });
  }
};

// @desc    Acknowledge one-time free Reva Pro trial welcome popup
// @route   POST /api/subscriptions/acknowledge-trial-welcome
// @access  Private (Artist)
exports.acknowledgeTrialWelcome = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can acknowledge the welcome trial notice.'
      });
    }

    const result = await subscriptionStore.acknowledgeTrialWelcome(artist.id, req.user.id);
    if (!result.ok) {
      return res.status(404).json({
        success: false,
        message: result.message || 'Subscription record not found.'
      });
    }

    res.status(200).json({
      success: true,
      subscription: result.subscription
    });
  } catch (error) {
    console.error('Acknowledge trial welcome error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to save welcome acknowledgement'
    });
  }
};

// @desc    Select or switch to the Free Plan
// @route   POST /api/subscriptions/select-free
// @access  Private (Artist)
exports.selectFreePlan = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can select an artist subscription plan.'
      });
    }

    const [currentSub, settings, freePlan] = await Promise.all([
      subscriptionStore.getArtistSubscription(artist.id, { autoAssignFree: false, userId: req.user.id }),
      subscriptionStore.getSettings(),
      subscriptionStore.getPlanBySlug('free')
    ]);

    if (!freePlan || !freePlan.isActive) {
      return res.status(400).json({
        success: false,
        message: 'The Free Plan is currently unavailable.'
      });
    }

    if (
      currentSub &&
      currentSub.planSlug !== 'free' &&
      currentSub.status === 'active' &&
      currentSub.expiryDate &&
      new Date(currentSub.expiryDate).getTime() > Date.now() &&
      !settings.allowSelfDowngrade
    ) {
      return res.status(403).json({
        success: false,
        code: 'SELF_DOWNGRADE_DISABLED',
        message: 'You currently have an active paid subscription. Cancel auto-renewal instead, and your account will return to Free when the current period ends.'
      });
    }

    const result = await subscriptionStore.activateFreePlan(artist.id, req.user.id, req.user.id);
    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message });
    }

    await ledgerStore.appendAuditLog({
      action: 'artist_selected_free_plan',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: { previousPlan: currentSub?.planSlug || 'none' }
    });

    res.status(200).json({
      success: true,
      message: 'You are now using the Free Plan.',
      subscription: result.subscription,
      activePlan: freePlan
    });
  } catch (error) {
    console.error('Select Free Plan error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to activate Free Plan'
    });
  }
};

// @desc    Initialize Paystack Checkout for Reva Pro (or officially launched Reva Premium)
// @route   POST /api/subscriptions/checkout
// @access  Private (Artist)
exports.initializeSubscriptionCheckout = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can subscribe to a paid artist plan.'
      });
    }

    const requestedSlug = String(req.body?.planSlug || '').trim().toLowerCase();
    if (!requestedSlug) {
      return res.status(400).json({
        success: false,
        message: 'Please select a subscription plan.'
      });
    }

    if (requestedSlug === 'free') {
      return res.status(400).json({
        success: false,
        message: 'The Free Plan does not require payment. Use the Select Free Plan action instead.'
      });
    }

    const plan = await subscriptionStore.getPlanBySlug(requestedSlug);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: 'Subscription plan not found.'
      });
    }

    if (plan.slug === 'reva_premium' && (plan.comingSoon || !plan.isLaunched)) {
      return res.status(403).json({
        success: false,
        code: 'REVA_PREMIUM_COMING_SOON',
        message: plan.comingSoonMessage || subscriptionStore.REVA_PREMIUM_COMING_SOON_MSG
      });
    }

    if (!plan.isActive) {
      return res.status(403).json({
        success: false,
        code: 'PLAN_INACTIVE',
        message: `${plan.name} is currently unavailable.`
      });
    }

    if (!subscriptionStore.isPlanConfiguredForPaidCheckout(plan)) {
      return res.status(400).json({
        success: false,
        code: 'PLAN_NOT_CONFIGURED',
        message: `${plan.name} pricing and duration have not been configured by an administrator yet.`
      });
    }

    const artistEmail = String(req.user.email || '').trim();
    if (!artistEmail) {
      return res.status(400).json({
        success: false,
        message: 'A valid account email address is required for Paystack Checkout.'
      });
    }

    const amountNgn = Math.round(Number(plan.priceNgn));
    const paymentRef = ledgerStore.generateReference('SUB');
    const origin = getRequestOrigin(req);
    const callbackUrl = origin
      ? `${origin}/artist-profile.html?subscriptionRef=${encodeURIComponent(paymentRef)}#artist-subscription-section`
      : undefined;

    const paystackRes = await paystackService.initializeTransaction({
      email: artistEmail,
      amountNgn,
      reference: paymentRef,
      callbackUrl,
      metadata: {
        paymentPurpose: 'artist_subscription',
        artistId: artist.id,
        userId: req.user.id,
        planId: plan.id,
        planSlug: plan.slug,
        planName: plan.name,
        durationDays: plan.durationDays,
        subscriptionPaymentRef: paymentRef
      }
    });

    if (!paystackRes.ok) {
      await ledgerStore.appendAuditLog({
        action: 'subscription_checkout_failed',
        actorId: req.user.id,
        actorRole: 'artist',
        artistId: artist.id,
        reference: paymentRef,
        amountNgn,
        details: { planSlug: plan.slug, code: paystackRes.code, message: paystackRes.message }
      });

      return res.status(paystackRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(paystackRes.configured),
        code: paystackRes.code || 'PAYSTACK_CHECKOUT_ERROR',
        message: paystackRes.message,
        providerStatus: paystackService.getProviderStatus()
      });
    }

    const artistName = req.user.user_metadata?.full_name || artist.account_name || artist.artist_name || 'Artist';
    const paymentRecord = {
      id: crypto.randomUUID(),
      reference: paymentRef,
      artistId: artist.id,
      userId: req.user.id,
      artistName,
      artistEmail,
      planId: plan.id,
      planSlug: plan.slug,
      planName: plan.name,
      durationDays: plan.durationDays,
      amountNgn,
      currency: 'NGN',
      status: 'awaiting_paystack_confirmation',
      providerName: 'Paystack',
      providerCheckoutUrl: paystackRes.data.authorizationUrl,
      paystackAccessCode: paystackRes.data.accessCode || '',
      paystackTransactionId: null,
      paystackChannel: null,
      confirmedVia: null,
      paidAt: null,
      periodStart: null,
      periodEnd: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await subscriptionStore.mutateSubscriptionPayments(async (payments) => {
      payments.unshift(paymentRecord);
    });

    await ledgerStore.appendAuditLog({
      action: 'subscription_checkout_initialized',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      reference: paymentRef,
      amountNgn,
      details: { planSlug: plan.slug, durationDays: plan.durationDays }
    });

    res.status(200).json({
      success: true,
      message: `Redirecting to Paystack Checkout for ${plan.name}...`,
      paymentReference: paymentRef,
      amountNgn,
      checkoutUrl: paystackRes.data.authorizationUrl,
      payment: paymentRecord
    });
  } catch (error) {
    console.error('Initialize subscription checkout error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to initialize subscription payment'
    });
  }
};

// @desc    Server-side verify Paystack subscription payment after callback or manual check
// @route   GET /api/subscriptions/payments/verify/:reference
// @access  Private (Artist owning the payment)
exports.verifyMySubscriptionPayment = async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      return res.status(400).json({ success: false, message: 'Payment reference is required.' });
    }

    const payments = await subscriptionStore.getAllSubscriptionPayments();
    const payment = payments.find(p => p.reference === reference);
    if (!payment || payment.userId !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Subscription payment record not found.' });
    }

    if (payment.status === 'confirmed') {
      const sub = await subscriptionStore.getArtistSubscription(payment.artistId, {
        autoAssignFree: false,
        userId: req.user.id
      });
      return res.status(200).json({
        success: true,
        alreadyConfirmed: true,
        message: `Your ${payment.planName} subscription is already confirmed and active.`,
        payment,
        subscription: sub
      });
    }

    const verifyRes = await paystackService.verifyTransaction(reference);
    if (!verifyRes.ok) {
      return res.status(verifyRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(verifyRes.configured),
        message: verifyRes.message
      });
    }

    const txData = verifyRes.data || {};
    const txStatus = String(txData.status || '').toLowerCase();
    if (txStatus !== 'success') {
      if (txStatus === 'failed' || txStatus === 'abandoned') {
        await subscriptionStore.mutateSubscriptionPayments(async (list) => {
          const idx = list.findIndex(p => p.reference === reference);
          if (idx !== -1 && list[idx].status !== 'confirmed') {
            list[idx] = { ...list[idx], status: 'failed', updatedAt: new Date().toISOString() };
          }
        });
      }
      return res.status(200).json({
        success: false,
        pending: txStatus === 'ongoing' || txStatus === 'pending',
        paystackStatus: txData.status || 'unknown',
        message: `Paystack reports payment status as "${txData.status || 'not completed'}".`
      });
    }

    const confirmed = await confirmSubscriptionPaystackPayment(reference, txData, 'artist_verify');
    if (!confirmed.ok) {
      return res.status(400).json({ success: false, message: confirmed.message });
    }

    return res.status(200).json({
      success: true,
      duplicate: Boolean(confirmed.duplicate),
      message: `Payment verified! Your ${confirmed.payment.planName} subscription is now active.`,
      payment: confirmed.payment,
      subscription: confirmed.subscription
    });
  } catch (error) {
    if (error.message === 'SUBSCRIPTION_AMOUNT_MISMATCH') {
      return res.status(400).json({
        success: false,
        message: 'Verified Paystack amount does not match the configured subscription plan price.'
      });
    }
    console.error('Verify subscription payment error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to verify subscription payment with Paystack'
    });
  }
};

// @desc    Cancel active paid subscription (disables auto-renewal, keeps benefits until period end)
// @route   POST /api/subscriptions/cancel
// @access  Private (Artist)
exports.cancelMySubscription = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist profile required.' });
    }

    const result = await subscriptionStore.cancelArtistSubscription(artist.id, req.user.id);
    if (!result.ok) {
      return res.status(400).json({ success: false, code: result.code, message: result.message });
    }

    await ledgerStore.appendAuditLog({
      action: 'artist_subscription_cancelled',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: {
        planSlug: result.subscription.planSlug,
        expiryDate: result.subscription.expiryDate
      }
    });

    res.status(200).json({
      success: true,
      message: result.subscription.expiryDate
        ? `Subscription cancelled. Your ${result.subscription.planName} access remains active until ${new Date(result.subscription.expiryDate).toLocaleDateString()}.`
        : 'Subscription cancelled.',
      subscription: result.subscription
    });
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(500).json({ success: false, message: 'Unable to cancel subscription' });
  }
};

// @desc    Reactivate auto-renewal on an active non-expired cancelled paid subscription
// @route   POST /api/subscriptions/reactivate
// @access  Private (Artist)
exports.reactivateMySubscription = async (req, res) => {
  try {
    const artist = await resolveArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist profile required.' });
    }

    const result = await subscriptionStore.reactivateArtistSubscription(artist.id, req.user.id);
    if (!result.ok) {
      return res.status(400).json({ success: false, code: result.code, message: result.message });
    }

    await ledgerStore.appendAuditLog({
      action: 'artist_subscription_reactivated',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: { planSlug: result.subscription.planSlug }
    });

    res.status(200).json({
      success: true,
      message: `${result.subscription.planName} renewal status reactivated.`,
      subscription: result.subscription
    });
  } catch (error) {
    console.error('Reactivate subscription error:', error);
    res.status(500).json({ success: false, message: 'Unable to reactivate subscription' });
  }
};

// ==================== ADMIN ENDPOINTS ====================

// @desc    Get full admin artist subscriptions overview (plans, artist list, payment history, settings)
// @route   GET /api/admin/subscriptions/overview
// @access  Private (Admin)
exports.getAdminSubscriptionOverview = async (_req, res) => {
  try {
    const [plans, settings, subscriptions, payments, { data: artistsRows }] = await Promise.all([
      subscriptionStore.getAllPlans(),
      subscriptionStore.getSettings(),
      subscriptionStore.getAllSubscriptions(),
      subscriptionStore.getAllSubscriptionPayments(),
      supabaseAdmin
        .from('artists')
        .select('id, user_id, account_name, state, application_status, created_at')
        .eq('application_status', 'approved')
        .order('created_at', { ascending: false })
    ]);

    const approvedArtists = Array.isArray(artistsRows) ? artistsRows : [];
    const userIds = [...new Set(approvedArtists.map(a => a.user_id).filter(Boolean))];
    const profileMap = new Map();
    const emailMap = new Map();

    if (userIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('id, full_name, role')
        .in('id', userIds);
      (profiles || []).forEach(p => profileMap.set(p.id, p));

      if (supabaseAdmin.auth?.admin?.listUsers) {
        try {
          const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
          (usersData?.users || []).forEach(u => emailMap.set(u.id, u.email || ''));
        } catch (_err) {}
      }
    }

    const subByArtistId = new Map(subscriptions.map(s => [String(s.artistId), s]));

    const artistSubscriptions = approvedArtists.map(artist => {
      const sub = subByArtistId.get(String(artist.id)) || null;
      const prof = profileMap.get(artist.user_id);
      const artistName = prof?.full_name || artist.account_name || 'Approved Artist';
      const artistEmail = emailMap.get(artist.user_id) || '';
      const planSlug = sub?.planSlug || (settings.autoAssignFreeOnApproval ? 'free' : 'unassigned');
      const matchedPlan = plans.find(p => p.slug === planSlug);

      return {
        artistId: artist.id,
        userId: artist.user_id,
        artistName,
        artistEmail,
        state: artist.state || '',
        planSlug,
        planName: matchedPlan?.name || (planSlug === 'unassigned' ? 'Not Selected' : planSlug),
        status: sub?.status || (settings.autoAssignFreeOnApproval ? 'active' : 'unassigned'),
        isTrial: Boolean(sub?.isTrial && sub?.status === 'trialing'),
        trialUsed: Boolean(sub?.trialUsed),
        trialStartDate: sub?.trialStartDate || null,
        trialExpiryDate: sub?.trialExpiryDate || null,
        startDate: sub?.startDate || null,
        expiryDate: sub?.expiryDate || null,
        autoRenew: Boolean(sub?.autoRenew),
        cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
        cancelledAt: sub?.cancelledAt || null,
        lastPaymentReference: sub?.lastPaymentReference || null,
        updatedAt: sub?.updatedAt || artist.created_at
      };
    });

    const confirmedPayments = payments.filter(p => p.status === 'confirmed');
    const pendingPayments = payments.filter(p => p.status === 'awaiting_paystack_confirmation');
    const totalSubscriptionRevenueNgn = confirmedPayments.reduce((sum, p) => sum + (Number(p.amountNgn) || 0), 0);

    const summary = {
      totalApprovedArtists: approvedArtists.length,
      freeArtistsCount: artistSubscriptions.filter(a => a.planSlug === 'free' && a.status === 'active').length,
      revaProActiveCount: artistSubscriptions.filter(a => a.planSlug === 'reva_pro' && (a.status === 'active' || a.status === 'trialing')).length,
      revaProTrialCount: artistSubscriptions.filter(a => a.planSlug === 'reva_pro' && a.isTrial && a.status === 'trialing').length,
      revaPremiumActiveCount: artistSubscriptions.filter(a => a.planSlug === 'reva_premium' && a.status === 'active').length,
      totalSubscriptionRevenueNgn,
      confirmedPaymentsCount: confirmedPayments.length,
      pendingPaymentsCount: pendingPayments.length
    };

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      plans,
      settings,
      summary,
      artistSubscriptions,
      payments: payments.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)),
      providerStatus: paystackService.getProviderStatus()
    });
  } catch (error) {
    console.error('Admin subscription overview error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to load artist subscription overview'
    });
  }
};

// @desc    Admin updates a subscription plan (description, price, duration, benefits, limitations, permissions, launch state)
// @route   PUT /api/admin/subscriptions/plans/:slug
// @access  Private (Admin)
exports.adminUpdatePlan = async (req, res) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const adminId = req.admin?.id || req.user?.id || 'admin';

    const result = await subscriptionStore.updatePlanBySlug(slug, req.body || {}, adminId);
    if (!result.ok) {
      const statusCode = result.code === 'PLAN_NOT_FOUND' ? 404 : 400;
      return res.status(statusCode).json({
        success: false,
        code: result.code,
        message: result.message
      });
    }

    await ledgerStore.appendAuditLog({
      action: 'admin_subscription_plan_updated',
      actorId: adminId,
      actorRole: 'admin',
      details: {
        planSlug: result.plan.slug,
        priceNgn: result.plan.priceNgn,
        durationDays: result.plan.durationDays,
        isActive: result.plan.isActive,
        isLaunched: result.plan.isLaunched,
        comingSoon: result.plan.comingSoon
      }
    });

    res.status(200).json({
      success: true,
      message: `${result.plan.name} plan settings updated successfully.`,
      plan: result.plan
    });
  } catch (error) {
    console.error('Admin update subscription plan error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to update subscription plan'
    });
  }
};

// @desc    Admin updates global subscription settings
// @route   PUT /api/admin/subscriptions/settings
// @access  Private (Admin)
exports.adminUpdateSettings = async (req, res) => {
  try {
    const adminId = req.admin?.id || req.user?.id || 'admin';
    const settings = await subscriptionStore.updateSettings(req.body || {}, adminId);

    await ledgerStore.appendAuditLog({
      action: 'admin_subscription_settings_updated',
      actorId: adminId,
      actorRole: 'admin',
      details: settings
    });

    res.status(200).json({
      success: true,
      message: 'Subscription settings saved.',
      settings
    });
  } catch (error) {
    console.error('Admin update subscription settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to save subscription settings'
    });
  }
};

// @desc    Admin verifies a pending Paystack subscription payment reference
// @route   POST /api/admin/subscriptions/payments/:reference/verify
// @access  Private (Admin)
exports.adminVerifySubscriptionPayment = async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    const payments = await subscriptionStore.getAllSubscriptionPayments();
    const payment = payments.find(p => p.reference === reference);

    if (!payment) {
      return res.status(404).json({ success: false, message: 'Subscription payment record not found.' });
    }

    if (payment.status === 'confirmed') {
      return res.status(200).json({
        success: true,
        message: 'Subscription payment is already confirmed.',
        payment
      });
    }

    const verifyRes = await paystackService.verifyTransaction(reference);
    if (!verifyRes.ok) {
      return res.status(verifyRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(verifyRes.configured),
        message: verifyRes.message
      });
    }

    const txData = verifyRes.data || {};
    if (String(txData.status || '').toLowerCase() !== 'success') {
      return res.status(200).json({
        success: false,
        message: `Paystack reports payment status as "${txData.status || 'not completed'}".`
      });
    }

    const adminId = req.admin?.id || req.user?.id || 'admin';
    const confirmed = await confirmSubscriptionPaystackPayment(reference, txData, `admin:${adminId}`);
    if (!confirmed.ok) {
      return res.status(400).json({ success: false, message: confirmed.message });
    }

    return res.status(200).json({
      success: true,
      message: `Subscription payment ${reference} verified and plan activated.`,
      payment: confirmed.payment,
      subscription: confirmed.subscription
    });
  } catch (error) {
    if (error.message === 'SUBSCRIPTION_AMOUNT_MISMATCH') {
      return res.status(400).json({
        success: false,
        message: 'Verified Paystack amount does not match the subscription record.'
      });
    }
    console.error('Admin verify subscription payment error:', error);
    res.status(500).json({ success: false, message: 'Unable to verify subscription payment' });
  }
};

// @desc    Admin assigns an available launched plan to an approved artist
// @route   POST /api/admin/subscriptions/artists/:artistId/assign
// @access  Private (Admin)
exports.adminAssignArtistPlan = async (req, res) => {
  try {
    const artistId = String(req.params.artistId || '').trim();
    const planSlug = String(req.body?.planSlug || '').trim().toLowerCase();
    const adminId = req.admin?.id || req.user?.id || 'admin';

    const { data: artist } = await supabaseAdmin
      .from('artists')
      .select('id, user_id, application_status')
      .eq('id', artistId)
      .single();

    if (!artist || artist.application_status !== 'approved') {
      return res.status(404).json({ success: false, message: 'Approved artist not found.' });
    }

    const plan = await subscriptionStore.getPlanBySlug(planSlug);
    if (!plan) {
      return res.status(404).json({ success: false, message: 'Plan not found.' });
    }

    if (plan.slug === 'reva_premium' && (!plan.isLaunched || plan.comingSoon)) {
      return res.status(403).json({
        success: false,
        code: 'REVA_PREMIUM_NOT_LAUNCHED',
        message: 'Reva Premium cannot be assigned until it is officially launched.'
      });
    }

    if (!plan.isActive) {
      return res.status(400).json({ success: false, message: `${plan.name} is currently inactive.` });
    }

    let result;
    if (plan.isFree) {
      result = await subscriptionStore.activateFreePlan(artist.id, artist.user_id, `admin:${adminId}`);
    } else {
      if (!plan.durationDays) {
        return res.status(400).json({
          success: false,
          message: `Set a duration for ${plan.name} before assigning it to an artist.`
        });
      }
      result = await subscriptionStore.activateOrExtendPaidSubscription({
        artistId: artist.id,
        userId: artist.user_id,
        plan,
        paymentReference: ledgerStore.generateReference('ADMIN-SUB'),
        source: `admin:${adminId}`
      });
    }

    await ledgerStore.appendAuditLog({
      action: 'admin_artist_plan_assigned',
      actorId: adminId,
      actorRole: 'admin',
      artistId: artist.id,
      details: { planSlug: plan.slug }
    });

    res.status(200).json({
      success: true,
      message: `${plan.name} assigned to artist.`,
      subscription: result.subscription
    });
  } catch (error) {
    console.error('Admin assign artist plan error:', error);
    res.status(500).json({ success: false, message: 'Unable to assign subscription plan' });
  }
};

exports.confirmSubscriptionPaystackPayment = confirmSubscriptionPaystackPayment;
