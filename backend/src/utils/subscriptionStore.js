const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson } = require('./appStore');
const ledgerStore = require('./ledgerStore');

const STORE_KEYS = {
  PLANS: 'subscriptions/plans.json',
  SUBSCRIPTIONS: 'subscriptions/artists.json',
  PAYMENTS: 'subscriptions/payments.json',
  SETTINGS: 'subscriptions/settings.json'
};

const REVA_PREMIUM_COMING_SOON_MSG =
  "We're preparing an exclusive experience for our artists. Reva Premium is coming soon.";

const DEFAULT_SETTINGS = {
  id: 'default',
  autoAssignFreeOnApproval: true,
  allowSelfDowngrade: true,
  gracePeriodDays: 0,
  renewalReminderDays: 5,
  updatedAt: null,
  updatedBy: null
};

const DEFAULT_PLANS = [
  {
    id: 'plan-free',
    slug: 'free',
    name: 'Free',
    description: '',
    priceNgn: 0,
    durationDays: null,
    benefits: [],
    limitations: [],
    permissions: {
      maxPortfolioWorks: null,
      maxActiveCommissions: null,
      allowVideoUploads: true,
      priorityVisibility: false
    },
    isFree: true,
    isActive: true,
    comingSoon: false,
    isLaunched: true,
    comingSoonMessage: '',
    sortOrder: 1,
    updatedAt: null,
    updatedBy: null
  },
  {
    id: 'plan-reva-pro',
    slug: 'reva_pro',
    name: 'Reva Pro',
    description: '',
    priceNgn: null,
    durationDays: null,
    benefits: [],
    limitations: [],
    permissions: {
      maxPortfolioWorks: null,
      maxActiveCommissions: null,
      allowVideoUploads: true,
      priorityVisibility: true
    },
    isFree: false,
    isActive: true,
    comingSoon: false,
    isLaunched: true,
    comingSoonMessage: '',
    sortOrder: 2,
    updatedAt: null,
    updatedBy: null
  },
  {
    id: 'plan-reva-premium',
    slug: 'reva_premium',
    name: 'Reva Premium',
    description: '',
    priceNgn: null,
    durationDays: null,
    benefits: [],
    limitations: [],
    permissions: {
      maxPortfolioWorks: null,
      maxActiveCommissions: null,
      allowVideoUploads: true,
      priorityVisibility: true
    },
    isFree: false,
    isActive: false,
    comingSoon: true,
    isLaunched: false,
    comingSoonMessage: REVA_PREMIUM_COMING_SOON_MSG,
    sortOrder: 3,
    updatedAt: null,
    updatedBy: null
  }
];

function sanitizeStringArray(arr, maxItems = 25, maxLen = 220) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(item => String(item || '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeNullablePositiveInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function normalizePermissions(raw = {}, fallback = {}) {
  const maxWorksRaw = raw.maxPortfolioWorks !== undefined ? raw.maxPortfolioWorks : fallback.maxPortfolioWorks;
  const maxCommRaw = raw.maxActiveCommissions !== undefined ? raw.maxActiveCommissions : fallback.maxActiveCommissions;
  return {
    maxPortfolioWorks: sanitizeNullablePositiveInt(maxWorksRaw),
    maxActiveCommissions: sanitizeNullablePositiveInt(maxCommRaw),
    allowVideoUploads: raw.allowVideoUploads !== undefined
      ? Boolean(raw.allowVideoUploads)
      : (fallback.allowVideoUploads !== undefined ? Boolean(fallback.allowVideoUploads) : true),
    priorityVisibility: raw.priorityVisibility !== undefined
      ? Boolean(raw.priorityVisibility)
      : Boolean(fallback.priorityVisibility)
  };
}

function isPlanConfiguredForPaidCheckout(plan) {
  if (!plan || plan.isFree) return false;
  if (plan.comingSoon || !plan.isLaunched || !plan.isActive) return false;
  const price = Number(plan.priceNgn);
  const duration = Number(plan.durationDays);
  return Number.isFinite(price) && price > 0 && Number.isFinite(duration) && duration > 0;
}

function normalizePlanRecord(storedPlan, defaultPlan) {
  const merged = {
    ...defaultPlan,
    ...(storedPlan || {}),
    slug: defaultPlan.slug,
    isFree: defaultPlan.isFree,
    sortOrder: defaultPlan.sortOrder
  };

  merged.name = String(merged.name || defaultPlan.name).trim().slice(0, 80) || defaultPlan.name;
  merged.description = String(merged.description || '').trim().slice(0, 600);
  merged.benefits = sanitizeStringArray(merged.benefits);
  merged.limitations = sanitizeStringArray(merged.limitations);
  merged.permissions = normalizePermissions(merged.permissions, defaultPlan.permissions);

  if (merged.isFree) {
    merged.priceNgn = 0;
    merged.durationDays = null;
    merged.comingSoon = false;
    merged.isLaunched = true;
    merged.comingSoonMessage = '';
  } else {
    const p = Number(merged.priceNgn);
    merged.priceNgn = (merged.priceNgn !== null && merged.priceNgn !== '' && Number.isFinite(p) && p > 0)
      ? Math.round(p)
      : null;
    merged.durationDays = sanitizeNullablePositiveInt(merged.durationDays);

    if (merged.slug === 'reva_premium') {
      merged.isLaunched = Boolean(merged.isLaunched);
      merged.comingSoon = !merged.isLaunched;
      merged.isActive = merged.isLaunched ? Boolean(merged.isActive) : false;
      merged.comingSoonMessage = String(merged.comingSoonMessage || REVA_PREMIUM_COMING_SOON_MSG).trim() || REVA_PREMIUM_COMING_SOON_MSG;
    } else {
      merged.comingSoon = false;
      merged.isLaunched = true;
      merged.comingSoonMessage = '';
    }
  }

  return {
    ...merged,
    isConfigured: merged.isFree ? true : isPlanConfiguredForCheckoutFlag(merged)
  };
}

function isPlanConfiguredForCheckoutFlag(plan) {
  const price = Number(plan?.priceNgn);
  const duration = Number(plan?.durationDays);
  return Number.isFinite(price) && price > 0 && Number.isFinite(duration) && duration > 0;
}

async function mirrorToSupabaseTable(table, payload, onConflict = 'id') {
  if (!isSupabaseConfigured || !supabaseAdmin) return;
  try {
    await supabaseAdmin.from(table).upsert(payload, { onConflict });
  } catch (_err) {
    // Non-blocking SQL mirror when SQL migration hasn't been executed yet
  }
}

async function getSettings() {
  const stored = await readJson(STORE_KEYS.SETTINGS, null);
  return {
    ...DEFAULT_SETTINGS,
    ...(stored || {})
  };
}

async function updateSettings(updates = {}, actorId = null) {
  return ledgerStore.withKeyLock(STORE_KEYS.SETTINGS, async () => {
    const cur = await getSettings();
    const graceRaw = updates.gracePeriodDays !== undefined ? Number(updates.gracePeriodDays) : cur.gracePeriodDays;
    const reminderRaw = updates.renewalReminderDays !== undefined ? Number(updates.renewalReminderDays) : cur.renewalReminderDays;

    const next = {
      ...cur,
      autoAssignFreeOnApproval: updates.autoAssignFreeOnApproval !== undefined
        ? Boolean(updates.autoAssignFreeOnApproval)
        : cur.autoAssignFreeOnApproval,
      allowSelfDowngrade: updates.allowSelfDowngrade !== undefined
        ? Boolean(updates.allowSelfDowngrade)
        : cur.allowSelfDowngrade,
      gracePeriodDays: Number.isFinite(graceRaw) && graceRaw >= 0 && graceRaw <= 60 ? Math.round(graceRaw) : cur.gracePeriodDays,
      renewalReminderDays: Number.isFinite(reminderRaw) && reminderRaw >= 0 && reminderRaw <= 30 ? Math.round(reminderRaw) : cur.renewalReminderDays,
      updatedAt: new Date().toISOString(),
      updatedBy: actorId || null
    };

    await writeJson(STORE_KEYS.SETTINGS, next);
    await mirrorToSupabaseTable('subscription_settings', {
      id: 'default',
      auto_assign_free_on_approval: next.autoAssignFreeOnApproval,
      allow_self_downgrade: next.allowSelfDowngrade,
      grace_period_days: next.gracePeriodDays,
      renewal_reminder_days: next.renewalReminderDays,
      updated_by: next.updatedBy,
      updated_at: next.updatedAt
    }, 'id');

    return next;
  });
}

async function getAllPlans() {
  const data = await readJson(STORE_KEYS.PLANS, { plans: {} });
  const storedMap = data && typeof data.plans === 'object' && data.plans !== null ? data.plans : {};
  return DEFAULT_PLANS.map(def => normalizePlanRecord(storedMap[def.slug], def))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

async function getPlanBySlug(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  const plans = await getAllPlans();
  return plans.find(p => p.slug === clean) || null;
}

async function updatePlanBySlug(slug, updates = {}, actorId = null) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const defaultPlan = DEFAULT_PLANS.find(p => p.slug === cleanSlug);
  if (!defaultPlan) {
    return { ok: false, code: 'PLAN_NOT_FOUND', message: 'Subscription plan not found.' };
  }

  return ledgerStore.withKeyLock(STORE_KEYS.PLANS, async () => {
    const data = await readJson(STORE_KEYS.PLANS, { plans: {} });
    const plansMap = data && typeof data.plans === 'object' && data.plans !== null ? { ...data.plans } : {};
    const current = normalizePlanRecord(plansMap[cleanSlug], defaultPlan);

    const candidate = {
      ...current,
      ...(updates.name !== undefined ? { name: String(updates.name || '').trim().slice(0, 80) || defaultPlan.name } : {}),
      ...(updates.description !== undefined ? { description: String(updates.description || '').trim().slice(0, 600) } : {}),
      ...(updates.benefits !== undefined ? { benefits: sanitizeStringArray(updates.benefits) } : {}),
      ...(updates.limitations !== undefined ? { limitations: sanitizeStringArray(updates.limitations) } : {}),
      ...(updates.permissions !== undefined ? { permissions: normalizePermissions(updates.permissions, current.permissions) } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: actorId || null
    };

    if (cleanSlug === 'free') {
      candidate.priceNgn = 0;
      candidate.durationDays = null;
      candidate.comingSoon = false;
      candidate.isLaunched = true;
      if (updates.isActive !== undefined) {
        candidate.isActive = Boolean(updates.isActive);
      }
    } else {
      if (updates.priceNgn !== undefined) {
        if (updates.priceNgn === null || updates.priceNgn === '') {
          candidate.priceNgn = null;
        } else {
          const parsedPrice = Math.round(Number(updates.priceNgn));
          if (!Number.isFinite(parsedPrice) || parsedPrice < 100 || parsedPrice > 50000000) {
            return { ok: false, code: 'INVALID_PRICE', message: 'Paid plan price must be between ₦100 and ₦50,000,000.' };
          }
          candidate.priceNgn = parsedPrice;
        }
      }

      if (updates.durationDays !== undefined) {
        if (updates.durationDays === null || updates.durationDays === '') {
          candidate.durationDays = null;
        } else {
          const parsedDays = Math.round(Number(updates.durationDays));
          if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
            return { ok: false, code: 'INVALID_DURATION', message: 'Subscription duration must be between 1 and 3,650 days.' };
          }
          candidate.durationDays = parsedDays;
        }
      }

      if (cleanSlug === 'reva_premium') {
        if (updates.comingSoonMessage !== undefined) {
          candidate.comingSoonMessage = String(updates.comingSoonMessage || '').trim().slice(0, 300) || REVA_PREMIUM_COMING_SOON_MSG;
        }
        if (updates.isLaunched !== undefined) {
          const wantLaunch = Boolean(updates.isLaunched);
          if (wantLaunch) {
            if (!candidate.priceNgn || !candidate.durationDays) {
              return {
                ok: false,
                code: 'LAUNCH_REQUIRES_PRICE_DURATION',
                message: 'Set a valid price and subscription duration before officially launching Reva Premium.'
              };
            }
            candidate.isLaunched = true;
            candidate.comingSoon = false;
            candidate.isActive = updates.isActive !== undefined ? Boolean(updates.isActive) : true;
          } else {
            candidate.isLaunched = false;
            candidate.comingSoon = true;
            candidate.isActive = false;
          }
        } else if (updates.isActive !== undefined) {
          if (!candidate.isLaunched && updates.isActive) {
            return {
              ok: false,
              code: 'REVA_PREMIUM_NOT_LAUNCHED',
              message: 'Officially launch Reva Premium before activating it for artists.'
            };
          }
          candidate.isActive = Boolean(updates.isActive);
        }
      } else {
        if (updates.isActive !== undefined) {
          candidate.isActive = Boolean(updates.isActive);
        }
      }
    }

    const normalized = normalizePlanRecord(candidate, defaultPlan);
    plansMap[cleanSlug] = normalized;
    await writeJson(STORE_KEYS.PLANS, { plans: plansMap });

    await mirrorToSupabaseTable('subscription_plans', {
      slug: normalized.slug,
      name: normalized.name,
      description: normalized.description,
      price_ngn: normalized.priceNgn,
      duration_days: normalized.durationDays,
      benefits: normalized.benefits,
      limitations: normalized.limitations,
      permissions: normalized.permissions,
      is_free: normalized.isFree,
      is_active: normalized.isActive,
      coming_soon: normalized.comingSoon,
      is_launched: normalized.isLaunched,
      coming_soon_message: normalized.comingSoonMessage,
      sort_order: normalized.sortOrder,
      updated_by: normalized.updatedBy,
      updated_at: normalized.updatedAt
    }, 'slug');

    return { ok: true, plan: normalized };
  });
}

async function getAllSubscriptionsMap() {
  const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
  return data && typeof data.subscriptions === 'object' && data.subscriptions !== null ? data.subscriptions : {};
}

function evaluateSubscriptionExpiry(sub, settings) {
  if (!sub) return null;
  if (sub.planSlug === 'free' || !sub.expiryDate) {
    return sub;
  }
  const graceMs = Math.max(0, Number(settings?.gracePeriodDays || 0)) * 86400000;
  const expiryMs = new Date(sub.expiryDate).getTime();
  if (Number.isFinite(expiryMs) && Date.now() > (expiryMs + graceMs) && sub.status !== 'expired') {
    return {
      ...sub,
      status: sub.cancelAtPeriodEnd ? 'cancelled' : 'expired',
      autoRenew: false,
      expiredAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }
  return sub;
}

async function getAllSubscriptions() {
  const [map, settings] = await Promise.all([getAllSubscriptionsMap(), getSettings()]);
  let changed = false;
  const nextMap = { ...map };
  for (const [artistId, sub] of Object.entries(nextMap)) {
    const evaluated = evaluateSubscriptionExpiry(sub, settings);
    if (evaluated && evaluated.status !== sub.status) {
      nextMap[artistId] = evaluated;
      changed = true;
    }
  }
  if (changed) {
    await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
      await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: nextMap });
    });
  }
  return Object.values(nextMap).sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
}

async function getArtistSubscription(artistId, { autoAssignFree = false, userId = null } = {}) {
  if (!artistId) return null;
  const key = String(artistId);
  const [map, settings] = await Promise.all([getAllSubscriptionsMap(), getSettings()]);
  let existing = map[key] || null;

  if (existing) {
    const evaluated = evaluateSubscriptionExpiry(existing, settings);
    if (evaluated && evaluated.status !== existing.status) {
      await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
        const latestData = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
        const latestMap = latestData.subscriptions && typeof latestData.subscriptions === 'object' ? { ...latestData.subscriptions } : {};
        latestMap[key] = evaluated;
        await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: latestMap });
      });
      existing = evaluated;
    }
    return existing;
  }

  if (autoAssignFree && settings.autoAssignFreeOnApproval) {
    const freePlan = await getPlanBySlug('free');
    if (freePlan && freePlan.isActive) {
      const created = await activateFreePlan(artistId, userId, 'system:auto_assign');
      return created.subscription || null;
    }
  }

  return null;
}

async function activateFreePlan(artistId, userId = null, actorId = null) {
  const freePlan = await getPlanBySlug('free');
  if (!freePlan || !freePlan.isActive) {
    return { ok: false, code: 'FREE_PLAN_INACTIVE', message: 'The Free Plan is currently unavailable.' };
  }

  const key = String(artistId);
  const now = new Date().toISOString();

  return ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const prev = map[key];

    const record = {
      id: prev?.id || crypto.randomUUID(),
      artistId: key,
      userId: userId ? String(userId) : (prev?.userId || null),
      planId: freePlan.id,
      planSlug: 'free',
      planName: freePlan.name,
      status: 'active',
      startDate: now,
      expiryDate: null,
      autoRenew: false,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      lastPaymentReference: prev?.lastPaymentReference || null,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
      updatedBy: actorId || userId || null
    };

    map[key] = record;
    await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });

    await mirrorToSupabaseTable('artist_subscriptions', {
      id: record.id,
      artist_id: record.artistId,
      user_id: record.userId,
      plan_slug: record.planSlug,
      status: record.status,
      start_date: record.startDate,
      expiry_date: null,
      auto_renew: false,
      cancel_at_period_end: false,
      cancelled_at: null,
      last_payment_reference: record.lastPaymentReference,
      updated_at: record.updatedAt
    }, 'artist_id');

    return { ok: true, subscription: record };
  });
}

async function activateOrExtendPaidSubscription({
  artistId,
  userId,
  plan,
  paymentReference,
  source = 'paystack'
}) {
  const key = String(artistId);
  const durationDays = Math.max(1, Number(plan.durationDays || 30));

  return ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const prev = map[key];
    const now = new Date();
    const nowIso = now.toISOString();

    let baseStart = now;
    if (
      prev &&
      prev.planSlug === plan.slug &&
      prev.status === 'active' &&
      prev.expiryDate &&
      new Date(prev.expiryDate).getTime() > now.getTime()
    ) {
      // Extending/renewing an active paid period preserves remaining days
      baseStart = new Date(prev.expiryDate);
    }

    const periodStart = (prev && prev.planSlug === plan.slug && prev.status === 'active' && prev.startDate && new Date(prev.expiryDate || 0).getTime() > now.getTime())
      ? prev.startDate
      : nowIso;
    const expiryDate = new Date(baseStart.getTime() + durationDays * 86400000).toISOString();

    const record = {
      id: prev?.id || crypto.randomUUID(),
      artistId: key,
      userId: userId ? String(userId) : (prev?.userId || null),
      planId: plan.id,
      planSlug: plan.slug,
      planName: plan.name,
      status: 'active',
      startDate: periodStart,
      expiryDate,
      autoRenew: true,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      lastPaymentReference: paymentReference,
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
      updatedBy: source
    };

    map[key] = record;
    await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });

    await mirrorToSupabaseTable('artist_subscriptions', {
      id: record.id,
      artist_id: record.artistId,
      user_id: record.userId,
      plan_slug: record.planSlug,
      status: record.status,
      start_date: record.startDate,
      expiry_date: record.expiryDate,
      auto_renew: true,
      cancel_at_period_end: false,
      cancelled_at: null,
      last_payment_reference: record.lastPaymentReference,
      updated_at: record.updatedAt
    }, 'artist_id');

    return { ok: true, subscription: record, periodStart: nowIso, periodEnd: expiryDate };
  });
}

async function cancelArtistSubscription(artistId, userId = null) {
  const key = String(artistId);
  return ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const prev = map[key];

    if (!prev || prev.planSlug === 'free') {
      return { ok: false, code: 'CANNOT_CANCEL_FREE', message: 'You are currently on the Free Plan. There is no paid subscription to cancel.' };
    }

    if (prev.status === 'expired' || prev.status === 'cancelled') {
      return { ok: false, code: 'ALREADY_INACTIVE', message: `Subscription is already ${prev.status}.` };
    }

    const nowIso = new Date().toISOString();
    const stillValid = prev.expiryDate && new Date(prev.expiryDate).getTime() > Date.now();
    const record = {
      ...prev,
      status: stillValid ? 'active' : 'cancelled',
      autoRenew: false,
      cancelAtPeriodEnd: true,
      cancelledAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId || prev.userId || null
    };

    map[key] = record;
    await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });

    await mirrorToSupabaseTable('artist_subscriptions', {
      id: record.id,
      artist_id: record.artistId,
      user_id: record.userId,
      plan_slug: record.planSlug,
      status: record.status,
      start_date: record.startDate,
      expiry_date: record.expiryDate,
      auto_renew: false,
      cancel_at_period_end: true,
      cancelled_at: record.cancelledAt,
      last_payment_reference: record.lastPaymentReference,
      updated_at: record.updatedAt
    }, 'artist_id');

    return { ok: true, subscription: record };
  });
}

async function reactivateArtistSubscription(artistId, userId = null) {
  const key = String(artistId);
  return ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const prev = map[key];

    if (!prev || prev.planSlug === 'free') {
      return { ok: false, code: 'NO_PAID_SUBSCRIPTION', message: 'No paid subscription found to reactivate.' };
    }
    if (!prev.expiryDate || new Date(prev.expiryDate).getTime() <= Date.now() || prev.status === 'expired') {
      return { ok: false, code: 'SUBSCRIPTION_EXPIRED', message: 'Your paid subscription has expired. Please renew via Paystack Checkout.' };
    }

    const nowIso = new Date().toISOString();
    const record = {
      ...prev,
      status: 'active',
      autoRenew: true,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      updatedAt: nowIso,
      updatedBy: userId || prev.userId || null
    };

    map[key] = record;
    await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });

    await mirrorToSupabaseTable('artist_subscriptions', {
      id: record.id,
      artist_id: record.artistId,
      user_id: record.userId,
      plan_slug: record.planSlug,
      status: record.status,
      start_date: record.startDate,
      expiry_date: record.expiryDate,
      auto_renew: true,
      cancel_at_period_end: false,
      cancelled_at: null,
      last_payment_reference: record.lastPaymentReference,
      updated_at: record.updatedAt
    }, 'artist_id');

    return { ok: true, subscription: record };
  });
}

async function getAllSubscriptionPayments() {
  const data = await readJson(STORE_KEYS.PAYMENTS, { payments: [] });
  return Array.isArray(data.payments) ? data.payments : [];
}

async function mutateSubscriptionPayments(mutatorFn) {
  return ledgerStore.withKeyLock(STORE_KEYS.PAYMENTS, async () => {
    const data = await readJson(STORE_KEYS.PAYMENTS, { payments: [] });
    const payments = Array.isArray(data.payments) ? [...data.payments] : [];
    const result = await mutatorFn(payments);
    await writeJson(STORE_KEYS.PAYMENTS, { payments });
    return result;
  });
}

async function getArtistEffectiveContext(artistId, userId = null) {
  const [plans, sub] = await Promise.all([
    getAllPlans(),
    getArtistSubscription(artistId, { autoAssignFree: true, userId })
  ]);

  const freePlan = plans.find(p => p.slug === 'free');
  let activePlan = freePlan;
  let effectiveTier = 'free';

  if (sub && sub.status === 'active') {
    const matched = plans.find(p => p.slug === sub.planSlug);
    if (matched && (matched.isFree || (matched.isLaunched && !matched.comingSoon))) {
      activePlan = matched;
      effectiveTier = matched.slug;
    }
  }

  return {
    subscription: sub,
    activePlan: activePlan || freePlan,
    effectiveTier,
    permissions: activePlan?.permissions || freePlan?.permissions || {
      maxPortfolioWorks: null,
      maxActiveCommissions: null,
      allowVideoUploads: true,
      priorityVisibility: false
    }
  };
}

module.exports = {
  REVA_PREMIUM_COMING_SOON_MSG,
  isPlanConfiguredForPaidCheckout,
  getSettings,
  updateSettings,
  getAllPlans,
  getPlanBySlug,
  updatePlanBySlug,
  getAllSubscriptions,
  getArtistSubscription,
  activateFreePlan,
  activateOrExtendPaidSubscription,
  cancelArtistSubscription,
  reactivateArtistSubscription,
  getAllSubscriptionPayments,
  mutateSubscriptionPayments,
  getArtistEffectiveContext
};
