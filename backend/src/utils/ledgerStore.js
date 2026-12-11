const crypto = require('crypto');
const { readJson, writeJson } = require('./appStore');

const STORE_KEYS = {
  SETTINGS: 'finances/settings.json',
  ORDERS: 'finances/orders.json',
  PAYMENTS: 'finances/payments.json',
  ESCROWS: 'finances/escrows.json',
  WALLETS: 'finances/wallets.json',
  WITHDRAWALS: 'finances/withdrawals.json',
  DISPUTES: 'finances/disputes.json',
  AUDIT: 'finances/audit.json',
  SAFETY_REPORTS: 'safety/reports.json',
  SAFETY_ACKS: 'safety/acknowledgements.json'
};

const DEFAULT_SETTINGS = {
  commissionRatePercent: 10,
  safetyPolicyVersion: '2026-04-v1',
  updatedAt: null,
  updatedBy: null
};

// Serialized per-key async lock to prevent concurrent read-modify-write races
const keyLocks = new Map();

function withKeyLock(key, task) {
  const prev = keyLocks.get(key) || Promise.resolve();
  const next = prev.then(task, task);
  keyLocks.set(key, next.catch(() => {}));
  return next;
}

function generateReference(prefix) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `ART-${prefix}-${datePart}-${rand}`;
}

async function getSettings() {
  const data = await readJson(STORE_KEYS.SETTINGS, null);
  return {
    ...DEFAULT_SETTINGS,
    ...(data || {})
  };
}

async function updateSettings(updates, actorId) {
  return withKeyLock(STORE_KEYS.SETTINGS, async () => {
    const current = await getSettings();
    const next = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
      updatedBy: actorId || null
    };
    await writeJson(STORE_KEYS.SETTINGS, next);
    return next;
  });
}

async function appendAuditLog({
  action,
  actorId,
  actorRole,
  orderId = null,
  artistId = null,
  clientId = null,
  reference = null,
  amountNgn = null,
  details = {}
}) {
  return withKeyLock(STORE_KEYS.AUDIT, async () => {
    const data = await readJson(STORE_KEYS.AUDIT, { entries: [] });
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const entry = {
      id: crypto.randomUUID(),
      reference: reference || generateReference('AUD'),
      action,
      actorId: actorId || 'system',
      actorRole: actorRole || 'system',
      orderId,
      artistId,
      clientId,
      amountNgn,
      details,
      createdAt: new Date().toISOString()
    };
    entries.unshift(entry);
    if (entries.length > 2000) entries.length = 2000;
    await writeJson(STORE_KEYS.AUDIT, { entries });
    return entry;
  });
}

async function getAuditLogs(limit = 200) {
  const data = await readJson(STORE_KEYS.AUDIT, { entries: [] });
  return (data.entries || []).slice(0, limit);
}

async function getAllOrderLedgers() {
  const data = await readJson(STORE_KEYS.ORDERS, { orders: {} });
  return data.orders || {};
}

async function getOrderLedger(orderId) {
  if (!orderId) return null;
  const orders = await getAllOrderLedgers();
  return orders[String(orderId)] || null;
}

async function upsertOrderLedger(orderId, updaterFn) {
  return withKeyLock(STORE_KEYS.ORDERS, async () => {
    const data = await readJson(STORE_KEYS.ORDERS, { orders: {} });
    const orders = data.orders && typeof data.orders === 'object' ? { ...data.orders } : {};
    const existing = orders[String(orderId)] || { orderId: String(orderId), createdAt: new Date().toISOString() };
    const updated = await updaterFn(existing);
    orders[String(orderId)] = {
      ...updated,
      orderId: String(orderId),
      updatedAt: new Date().toISOString()
    };
    await writeJson(STORE_KEYS.ORDERS, { orders });
    return orders[String(orderId)];
  });
}

async function getAllPayments() {
  const data = await readJson(STORE_KEYS.PAYMENTS, { payments: [] });
  return Array.isArray(data.payments) ? data.payments : [];
}

async function mutatePayments(mutatorFn) {
  return withKeyLock(STORE_KEYS.PAYMENTS, async () => {
    const data = await readJson(STORE_KEYS.PAYMENTS, { payments: [] });
    const payments = Array.isArray(data.payments) ? [...data.payments] : [];
    const result = await mutatorFn(payments);
    await writeJson(STORE_KEYS.PAYMENTS, { payments });
    return result;
  });
}

async function getAllEscrows() {
  const data = await readJson(STORE_KEYS.ESCROWS, { escrows: [] });
  return Array.isArray(data.escrows) ? data.escrows : [];
}

async function mutateEscrows(mutatorFn) {
  return withKeyLock(STORE_KEYS.ESCROWS, async () => {
    const data = await readJson(STORE_KEYS.ESCROWS, { escrows: [] });
    const escrows = Array.isArray(data.escrows) ? [...data.escrows] : [];
    const result = await mutatorFn(escrows);
    await writeJson(STORE_KEYS.ESCROWS, { escrows });
    return result;
  });
}

function maskAccountNumber(accountNumber) {
  const digits = String(accountNumber || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return digits;
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function buildEmptyWallet(artistId, artistUserId = null, artistName = '') {
  return {
    artistId: String(artistId),
    artistUserId: artistUserId ? String(artistUserId) : null,
    artistName: artistName || '',
    currency: 'NGN',
    pendingEarnings: 0,
    availableBalance: 0,
    pendingWithdrawalBalance: 0,
    totalEarnings: 0,
    totalWithdrawn: 0,
    bankAccount: null,
    bankVerificationStatus: 'Unverified', // Unverified | Verified
    bankVerificationNote: '',
    verifiedAt: null,
    transactions: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function sanitizeWalletForResponse(wallet, { includeRecipient = true, includeFullAccount = false } = {}) {
  if (!wallet) return null;
  const bank = wallet.bankAccount
    ? {
        bankName: wallet.bankAccount.bankName || '',
        bankCode: wallet.bankAccount.bankCode || '',
        accountNumberMasked: wallet.bankAccount.accountNumberMasked || maskAccountNumber(wallet.bankAccount.accountNumber),
        accountLast4: String(wallet.bankAccount.accountNumber || '').slice(-4),
        ...(includeFullAccount && wallet.bankAccount.accountNumber ? { accountNumber: wallet.bankAccount.accountNumber } : {}),
        accountName: wallet.bankAccount.accountName || '',
        accountType: wallet.bankAccount.accountType || '',
        routingDetails: wallet.bankAccount.routingDetails || '',
        payoutMethod: wallet.bankAccount.payoutMethod || (wallet.bankAccount.recipientCode ? 'paystack_transfer' : 'direct_payout_queue'),
        verificationStatus: wallet.bankAccount.verificationStatus || wallet.bankVerificationStatus || 'Unverified',
        verifiedAt: wallet.bankAccount.verifiedAt || wallet.verifiedAt || null,
        savedAt: wallet.bankAccount.savedAt || null,
        ...(includeRecipient && wallet.bankAccount.recipientCode ? { recipientCode: wallet.bankAccount.recipientCode } : {})
      }
    : null;

  return {
    ...wallet,
    bankAccount: bank
  };
}

async function getAllWallets() {
  const data = await readJson(STORE_KEYS.WALLETS, { wallets: {} });
  return data.wallets && typeof data.wallets === 'object' ? data.wallets : {};
}

async function ensureArtistWallet(artistId, artistUserId = null, artistName = '', fallbackBank = null) {
  if (!artistId) return null;
  return withKeyLock(STORE_KEYS.WALLETS, async () => {
    const data = await readJson(STORE_KEYS.WALLETS, { wallets: {} });
    const wallets = data.wallets && typeof data.wallets === 'object' ? { ...data.wallets } : {};
    const key = String(artistId);
    let wallet = wallets[key];
    let changed = false;

    if (!wallet) {
      wallet = buildEmptyWallet(artistId, artistUserId, artistName);
      changed = true;
    } else {
      if (artistUserId && !wallet.artistUserId) {
        wallet.artistUserId = String(artistUserId);
        changed = true;
      }
      if (artistName && !wallet.artistName) {
        wallet.artistName = artistName;
        changed = true;
      }
    }

    if (!wallet.bankAccount && fallbackBank && fallbackBank.accountNumber && fallbackBank.bankName) {
      wallet.bankAccount = {
        bankName: fallbackBank.bankName,
        bankCode: fallbackBank.bankCode || '',
        accountNumber: fallbackBank.accountNumber,
        accountNumberMasked: maskAccountNumber(fallbackBank.accountNumber),
        accountName: fallbackBank.accountName || artistName || '',
        recipientCode: '',
        verificationStatus: 'Unverified',
        verifiedAt: null
      };
      wallet.bankVerificationStatus = 'Saved';
      wallet.bankVerificationNote = 'Loaded from your artist profile. You can withdraw to this account, verify a Nigerian bank via Paystack, or switch to any bank/payout account.';
      changed = true;
    }

    if (changed) {
      wallet.updatedAt = new Date().toISOString();
      wallets[key] = wallet;
      await writeJson(STORE_KEYS.WALLETS, { wallets });
    }
    return wallet;
  });
}

async function mutateArtistWallet(artistId, mutatorFn, initMeta = {}) {
  return withKeyLock(STORE_KEYS.WALLETS, async () => {
    const data = await readJson(STORE_KEYS.WALLETS, { wallets: {} });
    const wallets = data.wallets && typeof data.wallets === 'object' ? { ...data.wallets } : {};
    const key = String(artistId);
    const existing = wallets[key] || buildEmptyWallet(artistId, initMeta.artistUserId, initMeta.artistName);
    const updated = await mutatorFn({
      ...existing,
      transactions: Array.isArray(existing.transactions) ? [...existing.transactions] : []
    });
    updated.updatedAt = new Date().toISOString();
    wallets[key] = updated;
    await writeJson(STORE_KEYS.WALLETS, { wallets });
    return updated;
  });
}

async function getAllWithdrawals() {
  const data = await readJson(STORE_KEYS.WITHDRAWALS, { withdrawals: [] });
  return Array.isArray(data.withdrawals) ? data.withdrawals : [];
}

async function mutateWithdrawals(mutatorFn) {
  return withKeyLock(STORE_KEYS.WITHDRAWALS, async () => {
    const data = await readJson(STORE_KEYS.WITHDRAWALS, { withdrawals: [] });
    const withdrawals = Array.isArray(data.withdrawals) ? [...data.withdrawals] : [];
    const result = await mutatorFn(withdrawals);
    await writeJson(STORE_KEYS.WITHDRAWALS, { withdrawals });
    return result;
  });
}

async function getAllDisputes() {
  const data = await readJson(STORE_KEYS.DISPUTES, { disputes: [] });
  return Array.isArray(data.disputes) ? data.disputes : [];
}

async function mutateDisputes(mutatorFn) {
  return withKeyLock(STORE_KEYS.DISPUTES, async () => {
    const data = await readJson(STORE_KEYS.DISPUTES, { disputes: [] });
    const disputes = Array.isArray(data.disputes) ? [...data.disputes] : [];
    const result = await mutatorFn(disputes);
    await writeJson(STORE_KEYS.DISPUTES, { disputes });
    return result;
  });
}

async function getSafetyAcknowledgements() {
  const data = await readJson(STORE_KEYS.SAFETY_ACKS, { users: {} });
  return data.users && typeof data.users === 'object' ? data.users : {};
}

async function recordSafetyAcknowledgement(userId, policyVersion, source = 'in_app') {
  if (!userId) return null;
  return withKeyLock(STORE_KEYS.SAFETY_ACKS, async () => {
    const data = await readJson(STORE_KEYS.SAFETY_ACKS, { users: {} });
    const users = data.users && typeof data.users === 'object' ? { ...data.users } : {};
    const entry = {
      userId: String(userId),
      policyVersion,
      source,
      acknowledgedAt: new Date().toISOString()
    };
    users[String(userId)] = entry;
    await writeJson(STORE_KEYS.SAFETY_ACKS, { users });
    return entry;
  });
}

async function getSafetyReports() {
  const data = await readJson(STORE_KEYS.SAFETY_REPORTS, { reports: [] });
  return Array.isArray(data.reports) ? data.reports : [];
}

async function mutateSafetyReports(mutatorFn) {
  return withKeyLock(STORE_KEYS.SAFETY_REPORTS, async () => {
    const data = await readJson(STORE_KEYS.SAFETY_REPORTS, { reports: [] });
    const reports = Array.isArray(data.reports) ? [...data.reports] : [];
    const result = await mutatorFn(reports);
    await writeJson(STORE_KEYS.SAFETY_REPORTS, { reports });
    return result;
  });
}

module.exports = {
  STORE_KEYS,
  DEFAULT_SETTINGS,
  generateReference,
  maskAccountNumber,
  sanitizeWalletForResponse,
  withKeyLock,
  getSettings,
  updateSettings,
  appendAuditLog,
  getAuditLogs,
  getAllOrderLedgers,
  getOrderLedger,
  upsertOrderLedger,
  getAllPayments,
  mutatePayments,
  getAllEscrows,
  mutateEscrows,
  getAllWallets,
  ensureArtistWallet,
  mutateArtistWallet,
  getAllWithdrawals,
  mutateWithdrawals,
  getAllDisputes,
  mutateDisputes,
  getSafetyAcknowledgements,
  recordSafetyAcknowledgement,
  getSafetyReports,
  mutateSafetyReports
};
