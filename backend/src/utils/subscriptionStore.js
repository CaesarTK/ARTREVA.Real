const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson, sanitizeKey } = require('./appStore');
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
  trialEnabled: true,
  trialDurationDays: 30,
  updatedAt: null,
  updatedBy: null
};

const DEFAULT_PLANS = [
  {
    id: 'plan-free',
    slug: 'free',
    name: 'Free',
    description: 'Free forever studio access for approved Artreva artists.',
    priceNgn: 0,
    durationDays: null,
    billingInterval: 'none',
    commissionRatePercent: 5,
    benefits: [
      'Up to 10 artwork uploads',
      '1 simultaneous active order',
      '₦0 subscription fee — Free forever',
      '5% commission fee on every sale'
    ],
    limitations: [
      'Maximum 10 artwork uploads',
      'Maximum 1 simultaneous active order',
      '5% platform commission on completed sales'
    ],
    permissions: {
      maxPortfolioWorks: 10,
      maxActiveCommissions: 1,
      commissionRatePercent: 5,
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
    description: 'Monthly subscription for growing artists with expanded upload capacity, up to 3 active orders, and 3% sales commission.',
    priceNgn: null,
    durationDays: 30,
    billingInterval: 'monthly',
    commissionRatePercent: 3,
    benefits: [
      'Up to 25 artwork uploads',
      'Up to 3 simultaneous active orders',
      '3% commission fee on every sale',
      'Monthly subscription (1-month free trial for newly approved artists)',
      'Priority artist directory visibility'
    ],
    limitations: [
      'Maximum 25 artwork uploads',
      'Maximum 3 simultaneous active orders'
    ],
    permissions: {
      maxPortfolioWorks: 25,
      maxActiveCommissions: 3,
      commissionRatePercent: 3,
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
    billingInterval: 'monthly',
    commissionRatePercent: null,
    benefits: [],
    limitations: [],
    permissions: {
      maxPortfolioWorks: null,
      maxActiveCommissions: null,
      commissionRatePercent: null,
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

function sanitizeNullableCommissionRate(val, fallback = null) {
  if (val === null || val === undefined || val === '') {
    return fallback !== undefined && fallback !== null ? fallback : null;
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 50) {
    return fallback !== undefined && fallback !== null ? fallback : null;
  }
  return Math.round(n * 100) / 100;
}

function normalizePermissions(raw = {}, fallback = {}) {
  const maxWorksRaw = raw.maxPortfolioWorks !== undefined ? raw.maxPortfolioWorks : fallback.maxPortfolioWorks;
  const maxCommRaw = raw.maxActiveCommissions !== undefined ? raw.maxActiveCommissions : fallback.maxActiveCommissions;
  const commRateRaw = raw.commissionRatePercent !== undefined ? raw.commissionRatePercent : fallback.commissionRatePercent;
  return {
    maxPortfolioWorks: sanitizeNullablePositiveInt(maxWorksRaw),
    maxActiveCommissions: sanitizeNullablePositiveInt(maxCommRaw),
    commissionRatePercent: sanitizeNullableCommissionRate(commRateRaw, fallback.commissionRatePercent ?? null),
    allowVideoUploads: raw.allowVideoUploads !== undefined
      ? Boolean(raw.allowVideoUploads)
      : (fallback.allowVideoUploads !== undefined ? Boolean(fallback.allowVideoUploads) : true),
    priorityVisibility: raw.priorityVisibility !== undefined
      ? Boolean(raw.priorityVisibility)
      : Boolean(fallback.priorityVisibility)
  };
}

function isPlanConfiguredForCheckoutFlag(plan) {
  const price = Number(plan?.priceNgn);
  const duration = Number(plan?.durationDays);
  return Number.isFinite(price) && price > 0 && Number.isFinite(duration) && duration > 0;
}

function isPlanConfiguredForPaidCheckout(plan) {
  if (!plan || plan.isFree) return false;
  if (plan.comingSoon || !plan.isLaunched || !plan.isActive) return false;
  return isPlanConfiguredForCheckoutFlag(plan);
}

function normalizePlanRecord(storedPlan, defaultPlan) {
  // If no admin has saved edits to this plan yet, honor current DEFAULT_PLANS values
  const hasAdminEdits = Boolean(storedPlan && (storedPlan.updatedAt || storedPlan.updatedBy));
  const effectiveStored = hasAdminEdits ? storedPlan : null;

  const merged = {
    ...defaultPlan,
    ...(effectiveStored || {}),
    slug: defaultPlan.slug,
    isFree: defaultPlan.isFree,
    sortOrder: defaultPlan.sortOrder
  };

  merged.name = String(merged.name || defaultPlan.name).trim().slice(0, 80) || defaultPlan.name;
  merged.description = String(merged.description || '').trim().slice(0, 600);
  merged.benefits = sanitizeStringArray(merged.benefits);
  merged.limitations = sanitizeStringArray(merged.limitations);
  merged.permissions = normalizePermissions(merged.permissions, defaultPlan.permissions);

  const explicitRate = effectiveStored?.commissionRatePercent !== undefined
    ? effectiveStored.commissionRatePercent
    : merged.permissions.commissionRatePercent;
  const normalizedRate = sanitizeNullableCommissionRate(explicitRate, defaultPlan.commissionRatePercent ?? null);
  merged.commissionRatePercent = normalizedRate;
  merged.permissions.commissionRatePercent = normalizedRate;

  if (merged.isFree) {
    merged.priceNgn = 0;
    merged.durationDays = null;
    merged.billingInterval = 'none';
    merged.comingSoon = false;
    merged.isLaunched = true;
    merged.comingSoonMessage = '';
  } else {
    const p = Number(merged.priceNgn);
    merged.priceNgn = (merged.priceNgn !== null && merged.priceNgn !== '' && Number.isFinite(p) && p > 0)
      ? Math.round(p)
      : null;
    merged.durationDays = sanitizeNullablePositiveInt(merged.durationDays);
    merged.billingInterval = merged.slug === 'reva_pro' ? 'monthly' : (merged.billingInterval || 'monthly');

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

async function mirrorToSupabaseTable(table, payload, onConflict = 'id') {
  if (!isSupabaseConfigured || !supabaseAdmin) return;
  try {
    await supabaseAdmin.from(table).upsert(payload, { onConflict });
  } catch (_err) {
    // Non-blocking SQL mirror when SQL migration hasn't been executed yet
  }
}

async function pushTrialNotification(userId, entry) {
  if (!userId || !entry) return;
  try {
    const notifKey = `notifications/${sanitizeKey(userId)}.json`;
    const cur = await readJson(notifKey, { items: [] });
    const items = Array.isArray(cur?.items) ? [...cur.items] : [];
    if (entry.id && items.some(i => i.id === entry.id)) return;
    items.unshift(entry);
    await writeJson(notifKey, { ...(cur || {}), items: items.slice(0, 120) });
  } catch (_err) {}
}

async function getSettings() {
  const stored = await readJson(STORE_KEYS.SETTINGS, null);
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(stored || {})
  };
  const trialDaysNum = Number(merged.trialDurationDays);
  merged.trialEnabled = merged.trialEnabled !== undefined ? Boolean(merged.trialEnabled) : true;
  merged.trialDurationDays = Number.isFinite(trialDaysNum) && trialDaysNum >= 1 && trialDaysNum <= 365
    ? Math.round(trialDaysNum)
    : 30;
  return merged;
}

async function updateSettings(updates = {}, actorId = null) {
  return ledgerStore.withKeyLock(STORE_KEYS.SETTINGS, async () => {
    const cur = await getSettings();
    const graceRaw = updates.gracePeriodDays !== undefined ? Number(updates.gracePeriodDays) : cur.gracePeriodDays;
    const reminderRaw = updates.renewalReminderDays !== undefined ? Number(updates.renewalReminderDays) : cur.renewalReminderDays;
    const trialDaysRaw = updates.trialDurationDays !== undefined ? Number(updates.trialDurationDays) : cur.trialDurationDays;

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
      trialEnabled: updates.trialEnabled !== undefined
        ? Boolean(updates.trialEnabled)
        : cur.trialEnabled,
      trialDurationDays: Number.isFinite(trialDaysRaw) && trialDaysRaw >= 1 && trialDaysRaw <= 365
        ? Math.round(trialDaysRaw)
        : cur.trialDurationDays,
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
      trial_enabled: next.trialEnabled,
      trial_duration_days: next.trialDurationDays,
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

    const nextPermissions = updates.permissions !== undefined
      ? normalizePermissions(updates.permissions, current.permissions)
      : { ...current.permissions };

    const incomingRate = updates.commissionRatePercent !== undefined
      ? updates.commissionRatePercent
      : updates.permissions?.commissionRatePercent;
    if (incomingRate !== undefined) {
      if (incomingRate === null || incomingRate === '') {
        nextPermissions.commissionRatePercent = cleanSlug === 'reva_premium' ? null : current.permissions.commissionRatePercent;
      } else {
        const parsedRate = Number(incomingRate);
        if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 50) {
          return {
            ok: false,
            code: 'INVALID_COMMISSION_RATE',
            message: 'Commission fee percentage must be between 0% and 50%.'
          };
        }
        nextPermissions.commissionRatePercent = Math.round(parsedRate * 100) / 100;
      }
    }

    const candidate = {
      ...current,
      ...(updates.name !== undefined ? { name: String(updates.name || '').trim().slice(0, 80) || defaultPlan.name } : {}),
      ...(updates.description !== undefined ? { description: String(updates.description || '').trim().slice(0, 600) } : {}),
      ...(updates.benefits !== undefined ? { benefits: sanitizeStringArray(updates.benefits) } : {}),
      ...(updates.limitations !== undefined ? { limitations: sanitizeStringArray(updates.limitations) } : {}),
      permissions: nextPermissions,
      commissionRatePercent: nextPermissions.commissionRatePercent,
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
      commission_rate_percent: normalized.commissionRatePercent,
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

function buildSupabaseSubPayload(record) {
  return {
    id: record.id,
    artist_id: record.artistId,
    user_id: record.userId,
    plan_slug: record.planSlug,
    status: record.status,
    is_trial: Boolean(record.isTrial),
    trial_used: Boolean(record.trialUsed),
    trial_start_date: record.trialStartDate || null,
    trial_expiry_date: record.trialExpiryDate || null,
    trial_welcome_acknowledged_at: record.trialWelcomeAcknowledgedAt || null,
    downgraded_from_trial_at: record.downgradedFromTrialAt || null,
    start_date: record.startDate,
    expiry_date: record.expiryDate || null,
    auto_renew: Boolean(record.autoRenew),
    cancel_at_period_end: Boolean(record.cancelAtPeriodEnd),
    cancelled_at: record.cancelledAt || null,
    last_payment_reference: record.lastPaymentReference || null,
    updated_at: record.updatedAt
  };
}

function evaluateSubscriptionExpiry(sub, settings, freePlan) {
  if (!sub) return { sub: null, changed: false, downgradedFromTrial: false };
  const nowIso = new Date().toISOString();

  // Automatic downgrade from expired 1-month Reva Pro trial -> Reva Free (without deleting works, interrupting orders, or auto-charging)
  if (sub.isTrial && (sub.status === 'trialing' || sub.status === 'active')) {
    const trialExpIso = sub.trialExpiryDate || sub.expiryDate;
    const trialExpMs = trialExpIso ? new Date(trialExpIso).getTime() : NaN;
    if (Number.isFinite(trialExpMs) && Date.now() > trialExpMs) {
      return {
        changed: true,
        downgradedFromTrial: true,
        sub: {
          ...sub,
          planId: freePlan?.id || 'plan-free',
          planSlug: 'free',
          planName: freePlan?.name || 'Free',
          status: 'active',
          isTrial: false,
          trialUsed: true,
          trialStartDate: sub.trialStartDate || sub.startDate,
          trialExpiryDate: trialExpIso,
          startDate: nowIso,
          expiryDate: null,
          autoRenew: false,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          downgradedFromTrialAt: nowIso,
          updatedBy: 'system:trial_expiry',
          updatedAt: nowIso
        }
      };
    }
    return { sub, changed: false, downgradedFromTrial: false };
  }

  if (sub.planSlug === 'free' || !sub.expiryDate) {
    return { sub, changed: false, downgradedFromTrial: false };
  }

  const graceMs = Math.max(0, Number(settings?.gracePeriodDays || 0)) * 86400000;
  const expiryMs = new Date(sub.expiryDate).getTime();
  if (Number.isFinite(expiryMs) && Date.now() > (expiryMs + graceMs) && sub.status !== 'expired') {
    return {
      changed: true,
      downgradedFromTrial: false,
      sub: {
        ...sub,
        status: sub.cancelAtPeriodEnd ? 'cancelled' : 'expired',
        autoRenew: false,
        expiredAt: nowIso,
        updatedAt: nowIso
      }
    };
  }
  return { sub, changed: false, downgradedFromTrial: false };
}

async function handleDowngradedTrialEffects(downgradedList = []) {
  for (const sub of downgradedList) {
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(sub), 'artist_id');
    await pushTrialNotification(sub.userId, {
      id: `trial_expired_${sub.artistId}`,
      type: 'subscription_trial_ended',
      title: 'Your Free Reva Pro Trial Has Ended',
      body: 'Your account has automatically moved to the Reva Free plan (10 uploads, 1 active order, 5% commission). Your uploaded artworks and ongoing orders remain untouched. Subscribe to Reva Pro anytime to unlock 25 uploads, 3 active orders, and 3% commission.',
      actionUrl: 'artist-profile.html#artist-subscription-section',
      created_at: sub.downgradedFromTrialAt || new Date().toISOString()
    });
    await ledgerStore.appendAuditLog({
      action: 'artist_trial_expired_downgraded_free',
      actorId: 'system:trial_expiry',
      actorRole: 'system',
      artistId: sub.artistId,
      details: {
        trialStartDate: sub.trialStartDate,
        trialExpiryDate: sub.trialExpiryDate,
        downgradedAt: sub.downgradedFromTrialAt
      }
    }).catch(() => {});
  }
}

async function getAllSubscriptions() {
  const [map, settings, freePlan] = await Promise.all([
    getAllSubscriptionsMap(),
    getSettings(),
    getPlanBySlug('free')
  ]);
  let changed = false;
  const nextMap = { ...map };
  const downgradedTrials = [];

  for (const [artistId, sub] of Object.entries(nextMap)) {
    const res = evaluateSubscriptionExpiry(sub, settings, freePlan);
    if (res.changed && res.sub) {
      nextMap[artistId] = res.sub;
      changed = true;
      if (res.downgradedFromTrial) {
        downgradedTrials.push(res.sub);
      }
    }
  }

  if (changed) {
    await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
      const latestData = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
      const latestMap = latestData.subscriptions && typeof latestData.subscriptions === 'object' ? { ...latestData.subscriptions } : {};
      for (const [artistId, sub] of Object.entries(nextMap)) {
        if (latestMap[artistId]) {
          const check = evaluateSubscriptionExpiry(latestMap[artistId], settings, freePlan);
          if (check.changed && check.sub) {
            latestMap[artistId] = check.sub;
          }
        } else {
          latestMap[artistId] = sub;
        }
      }
      await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: latestMap });
    });
    if (downgradedTrials.length > 0) {
      await handleDowngradedTrialEffects(downgradedTrials);
    }
  }
  return Object.values(nextMap).sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
}

async function getArtistSubscription(artistId, { autoAssignFree = false, userId = null } = {}) {
  if (!artistId) return null;
  const key = String(artistId);
  const [map, settings, freePlan] = await Promise.all([
    getAllSubscriptionsMap(),
    getSettings(),
    getPlanBySlug('free')
  ]);
  let existing = map[key] || null;

  if (existing) {
    const res = evaluateSubscriptionExpiry(existing, settings, freePlan);
    if (res.changed && res.sub) {
      let persisted = res.sub;
      await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
        const latestData = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
        const latestMap = latestData.subscriptions && typeof latestData.subscriptions === 'object' ? { ...latestData.subscriptions } : {};
        const recheck = evaluateSubscriptionExpiry(latestMap[key] || existing, settings, freePlan);
        persisted = recheck.changed && recheck.sub ? recheck.sub : (latestMap[key] || res.sub);
        latestMap[key] = persisted;
        await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: latestMap });
      });
      if (res.downgradedFromTrial) {
        await handleDowngradedTrialEffects([persisted]);
      }
      existing = persisted;
    }
    return existing;
  }

  if (autoAssignFree && settings.autoAssignFreeOnApproval) {
    if (freePlan && freePlan.isActive) {
      const created = await activateFreePlan(artistId, userId, 'system:auto_assign');
      return created.subscription || null;
    }
  }

  return null;
}

async function activateApprovalTrialOrDefault(artistId, userId = null, actorId = 'admin') {
  if (!artistId) {
    return { ok: false, message: 'Artist ID is required' };
  }
  const key = String(artistId);
  const [settings, plans] = await Promise.all([getSettings(), getAllPlans()]);
  const freePlan = plans.find(p => p.slug === 'free');
  const revaProPlan = plans.find(p => p.slug === 'reva_pro');

  let outcome = null;
  await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const existing = map[key] || null;

    // Preserve existing active paid subscriptions or artists who already used their one-time trial
    if (
      existing &&
      (existing.trialUsed ||
        existing.isTrial ||
        (existing.planSlug !== 'free' && (existing.status === 'active' || existing.status === 'trialing')))
    ) {
      outcome = { ok: true, subscription: existing, activatedTrial: false, preserved: true };
      return;
    }

    const trialDays = Math.max(1, Number(settings.trialDurationDays || 30));
    const trialEligible =
      settings.trialEnabled !== false &&
      trialDays > 0 &&
      !existing?.trialUsed &&
      revaProPlan &&
      revaProPlan.isActive;

    const now = new Date();
    const nowIso = now.toISOString();

    if (trialEligible) {
      const expiryIso = new Date(now.getTime() + trialDays * 86400000).toISOString();
      const record = {
        id: existing?.id || crypto.randomUUID(),
        artistId: key,
        userId: userId ? String(userId) : (existing?.userId || null),
        planId: revaProPlan.id,
        planSlug: 'reva_pro',
        planName: revaProPlan.name,
        status: 'trialing',
        isTrial: true,
        trialUsed: true,
        trialStartDate: nowIso,
        trialExpiryDate: expiryIso,
        trialWelcomeAcknowledgedAt: null,
        downgradedFromTrialAt: null,
        startDate: nowIso,
        expiryDate: expiryIso,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        lastPaymentReference: existing?.lastPaymentReference || null,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        updatedBy: actorId || 'admin'
      };
      map[key] = record;
      await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });
      outcome = { ok: true, subscription: record, activatedTrial: true, preserved: false };
      return;
    }

    if (existing) {
      outcome = { ok: true, subscription: existing, activatedTrial: false, preserved: true };
      return;
    }

    if (settings.autoAssignFreeOnApproval && freePlan && freePlan.isActive) {
      const record = {
        id: crypto.randomUUID(),
        artistId: key,
        userId: userId ? String(userId) : null,
        planId: freePlan.id,
        planSlug: 'free',
        planName: freePlan.name,
        status: 'active',
        isTrial: false,
        trialUsed: false,
        trialStartDate: null,
        trialExpiryDate: null,
        trialWelcomeAcknowledgedAt: null,
        downgradedFromTrialAt: null,
        startDate: nowIso,
        expiryDate: null,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        lastPaymentReference: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: actorId || 'system:auto_assign'
      };
      map[key] = record;
      await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });
      outcome = { ok: true, subscription: record, activatedTrial: false, preserved: false };
      return;
    }

    outcome = { ok: true, subscription: null, activatedTrial: false, preserved: false };
  });

  if (outcome?.subscription && !outcome.preserved) {
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(outcome.subscription), 'artist_id');
    if (outcome.activatedTrial) {
      const trialDays = Math.max(1, Number(settings.trialDurationDays || 30));
      const maxUploads = revaProPlan?.permissions?.maxPortfolioWorks ?? 25;
      const maxOrders = revaProPlan?.permissions?.maxActiveCommissions ?? 3;
      await pushTrialNotification(outcome.subscription.userId, {
        id: `trial_started_${key}`,
        type: 'subscription_trial_activated',
        title: `Welcome! ${trialDays}-Day Free Reva Pro Trial Activated`,
        body: `Your artist application is approved and your free ${trialDays}-day Reva Pro trial (${maxUploads} uploads, ${maxOrders} simultaneous active orders, 3% commission) is now active until ${new Date(outcome.subscription.trialExpiryDate).toLocaleDateString()}.`,
        actionUrl: 'artist-profile.html#artist-subscription-section',
        created_at: outcome.subscription.trialStartDate
      });
      await ledgerStore.appendAuditLog({
        action: 'artist_trial_activated',
        actorId: actorId || 'admin',
        actorRole: 'admin',
        artistId: key,
        details: {
          planSlug: 'reva_pro',
          trialStartDate: outcome.subscription.trialStartDate,
          trialExpiryDate: outcome.subscription.trialExpiryDate
        }
      }).catch(() => {});
    }
  }

  return outcome || { ok: true, subscription: null, activatedTrial: false };
}

async function acknowledgeTrialWelcome(artistId, userId = null) {
  if (!artistId) return { ok: false, message: 'Artist ID is required' };
  const key = String(artistId);
  let updatedRecord = null;

  await ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const existing = map[key];
    if (!existing) return;

    if (existing.trialWelcomeAcknowledgedAt) {
      updatedRecord = existing;
      return;
    }

    const nowIso = new Date().toISOString();
    updatedRecord = {
      ...existing,
      trialWelcomeAcknowledgedAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId || existing.userId || existing.updatedBy || null
    };
    map[key] = updatedRecord;
    await writeJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: map });
  });

  if (!updatedRecord) {
    return { ok: false, message: 'Subscription record not found.' };
  }

  await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(updatedRecord), 'artist_id');
  return { ok: true, subscription: updatedRecord };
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
      isTrial: false,
      trialUsed: Boolean(prev?.trialUsed),
      trialStartDate: prev?.trialStartDate || null,
      trialExpiryDate: prev?.trialExpiryDate || null,
      trialWelcomeAcknowledgedAt: prev?.trialWelcomeAcknowledgedAt || null,
      downgradedFromTrialAt: prev?.downgradedFromTrialAt || null,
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
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(record), 'artist_id');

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

    const prevHasRemainingPeriod =
      prev &&
      prev.planSlug === plan.slug &&
      (prev.status === 'active' || prev.status === 'trialing') &&
      prev.expiryDate &&
      new Date(prev.expiryDate).getTime() > now.getTime();

    // Smoothly transition from free trial or active Reva Pro without interrupting benefits or losing remaining days
    const baseStart = prevHasRemainingPeriod ? new Date(prev.expiryDate) : now;
    const periodStart = prevHasRemainingPeriod && prev.startDate ? prev.startDate : nowIso;
    const expiryDate = new Date(baseStart.getTime() + durationDays * 86400000).toISOString();

    const record = {
      id: prev?.id || crypto.randomUUID(),
      artistId: key,
      userId: userId ? String(userId) : (prev?.userId || null),
      planId: plan.id,
      planSlug: plan.slug,
      planName: plan.name,
      status: 'active',
      isTrial: false,
      trialUsed: Boolean(prev?.trialUsed || prev?.isTrial),
      trialStartDate: prev?.trialStartDate || null,
      trialExpiryDate: prev?.trialExpiryDate || null,
      trialWelcomeAcknowledgedAt: prev?.trialWelcomeAcknowledgedAt || (prev?.isTrial ? nowIso : null),
      downgradedFromTrialAt: prev?.downgradedFromTrialAt || null,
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
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(record), 'artist_id');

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

    if (prev.isTrial && prev.status === 'trialing') {
      return {
        ok: false,
        code: 'FREE_TRIAL_NO_AUTO_CHARGE',
        message: 'Your 1-month Reva Pro trial is completely free and will not auto-charge you. It will automatically move to Free when the trial ends.'
      };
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
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(record), 'artist_id');

    return { ok: true, subscription: record };
  });
}

async function reactivateArtistSubscription(artistId, userId = null) {
  const key = String(artistId);
  return ledgerStore.withKeyLock(STORE_KEYS.SUBSCRIPTIONS, async () => {
    const data = await readJson(STORE_KEYS.SUBSCRIPTIONS, { subscriptions: {} });
    const map = data.subscriptions && typeof data.subscriptions === 'object' ? { ...data.subscriptions } : {};
    const prev = map[key];

    if (!prev || prev.planSlug === 'free' || prev.isTrial) {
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
    await mirrorToSupabaseTable('artist_subscriptions', buildSupabaseSubPayload(record), 'artist_id');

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
  const [plans, sub, financeSettings] = await Promise.all([
    getAllPlans(),
    getArtistSubscription(artistId, { autoAssignFree: true, userId }),
    ledgerStore.getSettings()
  ]);

  const freePlan = plans.find(p => p.slug === 'free');
  let activePlan = freePlan;
  let effectiveTier = 'free';

  if (sub && (sub.status === 'active' || sub.status === 'trialing')) {
    const matched = plans.find(p => p.slug === sub.planSlug);
    if (matched && (matched.isFree || (matched.isLaunched && !matched.comingSoon))) {
      activePlan = matched;
      effectiveTier = matched.slug;
    }
  }

  const fallbackRate = Number.isFinite(Number(financeSettings?.commissionRatePercent))
    ? Number(financeSettings.commissionRatePercent)
    : 5;
  const planRateRaw = activePlan?.permissions?.commissionRatePercent ?? activePlan?.commissionRatePercent;
  const commissionRatePercent = Number.isFinite(Number(planRateRaw)) ? Number(planRateRaw) : fallbackRate;

  const isTrialActive = Boolean(sub && sub.isTrial && sub.status === 'trialing' && sub.planSlug !== 'free');
  const trialExpiryIso = isTrialActive ? (sub.trialExpiryDate || sub.expiryDate || null) : null;
  const trialMsLeft = trialExpiryIso ? Math.max(0, new Date(trialExpiryIso).getTime() - Date.now()) : 0;
  const trialDaysRemaining = isTrialActive && trialMsLeft > 0 ? Math.ceil(trialMsLeft / 86400000) : 0;
  const shouldShowTrialWelcomePopup = Boolean(isTrialActive && !sub.trialWelcomeAcknowledgedAt);

  return {
    subscription: sub,
    activePlan: activePlan || freePlan,
    effectiveTier,
    isTrial: isTrialActive,
    trialDaysRemaining,
    trialStartDate: sub?.trialStartDate || null,
    trialExpiryDate: sub?.trialExpiryDate || null,
    shouldShowTrialWelcomePopup,
    commissionRatePercent,
    permissions: {
      ...(activePlan?.permissions || freePlan?.permissions || {
        maxPortfolioWorks: 10,
        maxActiveCommissions: 1,
        allowVideoUploads: true,
        priorityVisibility: false
      }),
      commissionRatePercent
    }
  };
}

async function getArtistEffectiveCommissionRate(artistId, userId = null) {
  if (!artistId) {
    const settings = await ledgerStore.getSettings();
    return Number(settings?.commissionRatePercent ?? 5);
  }
  const ctx = await getArtistEffectiveContext(artistId, userId);
  return ctx.commissionRatePercent;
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
  activateApprovalTrialOrDefault,
  acknowledgeTrialWelcome,
  activateFreePlan,
  activateOrExtendPaidSubscription,
  cancelArtistSubscription,
  reactivateArtistSubscription,
  getAllSubscriptionPayments,
  mutateSubscriptionPayments,
  getArtistEffectiveContext,
  getArtistEffectiveCommissionRate
};

