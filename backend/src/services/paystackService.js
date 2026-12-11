const crypto = require('crypto');

/**
 * Artreva Paystack Payment & Transfer Integration Service
 * -------------------------------------------------------------------------
 * Official Paystack REST API integration (server-side only).
 * Never expose PAYSTACK_SECRET_KEY to the frontend.
 *
 * Environment Variables (.env):
 *   PAYSTACK_SECRET_KEY=sk_test_... or sk_live_...
 *   PAYSTACK_PUBLIC_KEY=pk_test_... or pk_live_... (optional)
 */

const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const BANK_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

let bankListCache = {
  banks: [],
  fetchedAt: 0
};

function getConfig() {
  const secretKey = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  const publicKey = String(process.env.PAYSTACK_PUBLIC_KEY || '').trim();
  return {
    secretKey,
    publicKey,
    mode: secretKey.startsWith('sk_live_')
      ? 'live'
      : secretKey.startsWith('sk_test_')
        ? 'test'
        : 'unconfigured'
  };
}

function getProviderStatus() {
  const cfg = getConfig();
  const missing = [];
  if (!cfg.secretKey) missing.push('PAYSTACK_SECRET_KEY');

  return {
    configured: Boolean(cfg.secretKey),
    providerName: 'Paystack',
    mode: cfg.mode,
    publicKeyConfigured: Boolean(cfg.publicKey),
    webhookConfigured: Boolean(cfg.secretKey),
    webhookEndpoint: '/api/payments/webhook',
    missingEnvVars: missing
  };
}

function isConfigured() {
  return Boolean(getConfig().secretKey);
}

function unconfiguredResult(actionLabel) {
  const status = getProviderStatus();
  return {
    ok: false,
    configured: false,
    code: 'PAYSTACK_NOT_CONFIGURED',
    message: `Cannot ${actionLabel}: Paystack is not configured. Add PAYSTACK_SECRET_KEY to server environment variables (.env).`,
    providerStatus: status
  };
}

/**
 * Verify Paystack webhook signature using HMAC-SHA512 of raw request body
 * against the x-paystack-signature header.
 */
function verifyWebhookSignature(rawBody, signatureHeader) {
  const cfg = getConfig();
  if (!cfg.secretKey) {
    return {
      valid: false,
      reason: 'PAYSTACK_SECRET_KEY is not configured on the server'
    };
  }

  const provided = String(signatureHeader || '').trim();
  if (!provided || !rawBody) {
    return {
      valid: false,
      reason: 'Missing x-paystack-signature header or request body'
    };
  }

  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expectedHex = crypto
    .createHmac('sha512', cfg.secretKey)
    .update(bodyBuf)
    .digest('hex');

  const providedBuf = Buffer.from(provided.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Invalid Paystack webhook signature' };
  }

  const matches = crypto.timingSafeEqual(providedBuf, expectedBuf);
  return matches
    ? { valid: true }
    : { valid: false, reason: 'Invalid Paystack webhook signature' };
}

/**
 * Create and verify short-lived server-side HMAC tokens proving Paystack
 * resolved a specific Nigerian bank account number for a specific artist.
 */
function getBankProofSecret() {
  const cfg = getConfig();
  return cfg.secretKey || process.env.JWT_SECRET || process.env.MOCK_TOKEN_SECRET || '';
}

function signBankVerificationProof({ artistId, bankCode, accountNumber, accountName }) {
  const secret = getBankProofSecret();
  if (!secret) return '';
  const expiresAt = Date.now() + 30 * 60 * 1000; // 30 minutes
  const payload = `${String(artistId)}|${String(bankCode)}|${String(accountNumber)}|${String(accountName).toUpperCase()}|${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${expiresAt}.${sig}`;
}

function verifyBankVerificationProof({ artistId, bankCode, accountNumber, accountName, token }) {
  const secret = getBankProofSecret();
  if (!secret || !token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;

  const payload = `${String(artistId)}|${String(bankCode)}|${String(accountNumber)}|${String(accountName).toUpperCase()}|${expiresAt}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  const a = Buffer.from(providedSig.toLowerCase(), 'utf8');
  const b = Buffer.from(expectedSig.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function callPaystack(method, endpointPath, body = null) {
  const cfg = getConfig();
  if (!cfg.secretKey) {
    return unconfiguredResult(`call Paystack ${endpointPath}`);
  }

  try {
    const options = {
      method,
      headers: {
        Authorization: `Bearer ${cfg.secretKey}`,
        'Content-Type': 'application/json'
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined
    };

    if (body !== null && method !== 'GET') {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(`${PAYSTACK_BASE_URL}${endpointPath}`, options);
    const json = await response.json().catch(() => ({}));

    if (!response.ok || json.status === false) {
      return {
        ok: false,
        configured: true,
        httpStatus: response.status,
        code: json.code || 'PAYSTACK_API_ERROR',
        message: json.message || `Paystack rejected request (${response.status}).`,
        raw: json
      };
    }

    return {
      ok: true,
      configured: true,
      data: json.data,
      meta: json.meta || null,
      message: json.message || 'Success'
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      code: 'PAYSTACK_NETWORK_ERROR',
      message: `Unable to reach Paystack API: ${err?.message || 'Network error'}`
    };
  }
}

/**
 * Classify Paystack Nigerian bank institutions without excluding or dropping any.
 */
function classifyInstitution(bank) {
  const name = String(bank?.name || '').toLowerCase();
  const type = String(bank?.type || '').toLowerCase();

  if (type.includes('microfinance') || /\b(microfinance|mfb)\b/i.test(name)) {
    return { category: 'microfinance', categoryLabel: 'Microfinance Bank' };
  }

  if (
    type === 'mobile_money' ||
    /\b(psb|payment service|mobile money|digital|opay|palmpay|paga|carbon|fairmoney|mortgage|merchant|trust|cooperative|wallet)\b/i.test(name)
  ) {
    return { category: 'other', categoryLabel: 'Other Supported Institution' };
  }

  if (type === 'nuban' || type === 'commercial' || /\bbank\b/i.test(name)) {
    return { category: 'commercial', categoryLabel: 'Commercial Bank' };
  }

  return { category: 'other', categoryLabel: 'Other Supported Institution' };
}

/**
 * 1. Fetch & cache supported Nigerian banks from Paystack List Banks API
 *    Includes Commercial Banks, Microfinance Banks, and Other Supported Institutions.
 */
async function listNigerianBanks({ forceRefresh = false } = {}) {
  if (!isConfigured()) {
    return unconfiguredResult('load supported Nigerian banks');
  }

  const cacheValid = !forceRefresh && bankListCache.banks.length > 0 && (Date.now() - bankListCache.fetchedAt) < BANK_CACHE_TTL_MS;
  if (cacheValid) {
    return {
      ok: true,
      configured: true,
      cached: true,
      fetchedAt: new Date(bankListCache.fetchedAt).toISOString(),
      banks: bankListCache.banks
    };
  }

  const collected = [];
  let nextCursor = '';
  let page = 0;

  while (page < 8) {
    page += 1;
    const qs = new URLSearchParams({
      country: 'nigeria',
      currency: 'NGN',
      perPage: '100',
      use_cursor: 'true'
    });
    if (nextCursor) qs.set('next', nextCursor);

    const res = await callPaystack('GET', `/bank?${qs.toString()}`);
    if (!res.ok) {
      if (bankListCache.banks.length > 0) {
        return {
          ok: true,
          configured: true,
          cached: true,
          stale: true,
          fetchedAt: new Date(bankListCache.fetchedAt).toISOString(),
          banks: bankListCache.banks
        };
      }
      return res;
    }

    const batch = Array.isArray(res.data) ? res.data : [];
    collected.push(...batch);

    const cursor = res.meta && res.meta.next ? String(res.meta.next) : '';
    if (!cursor || batch.length === 0 || cursor === nextCursor) {
      break;
    }
    nextCursor = cursor;
  }

  const deduped = new Map();
  for (const item of collected) {
    if (!item || !item.code || !item.name) continue;
    if (item.is_deleted === true || item.active === false) continue;

    const code = String(item.code).trim();
    if (deduped.has(code)) continue;

    const classified = classifyInstitution(item);
    deduped.set(code, {
      id: item.id || null,
      name: String(item.name).trim(),
      slug: String(item.slug || '').trim(),
      code,
      type: String(item.type || 'nuban').trim(),
      currency: String(item.currency || 'NGN').trim(),
      country: String(item.country || 'Nigeria').trim(),
      category: classified.category,
      categoryLabel: classified.categoryLabel
    });
  }

  const sortedBanks = Array.from(deduped.values()).sort((a, b) => a.name.localeCompare(b.name));
  bankListCache = {
    banks: sortedBanks,
    fetchedAt: Date.now()
  };

  return {
    ok: true,
    configured: true,
    cached: false,
    fetchedAt: new Date(bankListCache.fetchedAt).toISOString(),
    banks: sortedBanks
  };
}

/**
 * 2. Resolve Nigerian bank account number automatically via Paystack Resolve Account API
 */
async function resolveBankAccount({ accountNumber, bankCode }) {
  if (!isConfigured()) {
    return unconfiguredResult('verify bank account number');
  }

  const cleanAcc = String(accountNumber || '').trim();
  const cleanCode = String(bankCode || '').trim();
  if (!/^\d{10}$/.test(cleanAcc) || !cleanCode) {
    return {
      ok: false,
      configured: true,
      code: 'INVALID_BANK_INPUT',
      message: 'Select a supported bank and enter a valid 10-digit Nigerian account number.'
    };
  }

  const qs = new URLSearchParams({
    account_number: cleanAcc,
    bank_code: cleanCode
  });

  const res = await callPaystack('GET', `/bank/resolve?${qs.toString()}`);
  if (!res.ok) {
    return res;
  }

  const accountName = String(res.data?.account_name || '').trim();
  if (!accountName) {
    return {
      ok: false,
      configured: true,
      code: 'BANK_RESOLUTION_EMPTY',
      message: 'Paystack could not return a registered account name for these details.'
    };
  }

  return {
    ok: true,
    configured: true,
    data: {
      accountNumber: String(res.data?.account_number || cleanAcc).trim(),
      bankCode: cleanCode,
      accountName,
      bankId: res.data?.bank_id || null
    }
  };
}

/**
 * 3. Create Paystack Transfer Recipient for verified Nigerian bank details
 */
async function createTransferRecipient({ name, accountNumber, bankCode }) {
  if (!isConfigured()) {
    return unconfiguredResult('create Paystack transfer recipient');
  }

  const res = await callPaystack('POST', '/transferrecipient', {
    type: 'nuban',
    name: String(name || '').trim(),
    account_number: String(accountNumber || '').trim(),
    bank_code: String(bankCode || '').trim(),
    currency: 'NGN'
  });

  if (!res.ok) {
    return res;
  }

  const recipientCode = String(res.data?.recipient_code || '').trim();
  if (!recipientCode) {
    return {
      ok: false,
      configured: true,
      code: 'RECIPIENT_CREATION_FAILED',
      message: 'Paystack did not return a transfer recipient code.'
    };
  }

  return {
    ok: true,
    configured: true,
    data: {
      recipientCode,
      name: res.data?.name || name,
      details: res.data?.details || null,
      raw: res.data
    }
  };
}

/**
 * 4. Initialize Paystack Checkout transaction (amount strictly in kobo)
 */
async function initializeTransaction({
  email,
  amountNgn,
  reference,
  callbackUrl,
  metadata = {}
}) {
  if (!isConfigured()) {
    return unconfiguredResult('initialize Paystack checkout');
  }

  const cleanAmountNgn = Math.round(Number(amountNgn) || 0);
  if (cleanAmountNgn <= 0) {
    return {
      ok: false,
      configured: true,
      code: 'INVALID_AMOUNT',
      message: 'Payment amount must be greater than zero.'
    };
  }

  const res = await callPaystack('POST', '/transaction/initialize', {
    email: String(email || '').trim(),
    amount: cleanAmountNgn * 100, // Kobo
    currency: 'NGN',
    reference: String(reference || '').trim(),
    callback_url: callbackUrl || undefined,
    metadata
  });

  if (!res.ok) {
    return res;
  }

  return {
    ok: true,
    configured: true,
    data: {
      authorizationUrl: res.data?.authorization_url || '',
      accessCode: res.data?.access_code || '',
      reference: res.data?.reference || reference
    }
  };
}

/**
 * 5. Verify a Paystack transaction by reference
 */
async function verifyTransaction(reference) {
  if (!isConfigured()) {
    return unconfiguredResult('verify Paystack transaction');
  }

  const cleanRef = String(reference || '').trim();
  if (!cleanRef) {
    return {
      ok: false,
      configured: true,
      code: 'MISSING_REFERENCE',
      message: 'Transaction reference is required.'
    };
  }

  const res = await callPaystack('GET', `/transaction/verify/${encodeURIComponent(cleanRef)}`);
  if (!res.ok) return res;

  return {
    ok: true,
    configured: true,
    data: res.data
  };
}

/**
 * 6. Initiate Paystack Transfer to artist's verified Transfer Recipient
 */
async function initiateTransfer({
  amountNgn,
  recipientCode,
  reference,
  reason = 'Artreva Artist Earnings Withdrawal'
}) {
  if (!isConfigured()) {
    return unconfiguredResult('initiate artist transfer payout');
  }

  const cleanAmountNgn = Math.round(Number(amountNgn) || 0);
  if (cleanAmountNgn <= 0 || !recipientCode) {
    return {
      ok: false,
      configured: true,
      code: 'INVALID_TRANSFER_PARAMS',
      message: 'Valid transfer amount and verified Paystack recipient code are required.'
    };
  }

  const res = await callPaystack('POST', '/transfer', {
    source: 'balance',
    amount: cleanAmountNgn * 100, // Kobo
    currency: 'NGN',
    recipient: String(recipientCode).trim(),
    reference: String(reference || '').trim(),
    reason: String(reason || '').slice(0, 100)
  });

  if (!res.ok) {
    return res;
  }

  return {
    ok: true,
    configured: true,
    data: {
      transferCode: res.data?.transfer_code || '',
      id: res.data?.id || null,
      reference: res.data?.reference || reference,
      status: String(res.data?.status || 'pending').toLowerCase(),
      raw: res.data
    }
  };
}

/**
 * 7. Verify a Paystack transfer by reference
 */
async function verifyTransfer(reference) {
  if (!isConfigured()) {
    return unconfiguredResult('verify Paystack transfer');
  }

  const cleanRef = String(reference || '').trim();
  if (!cleanRef) {
    return {
      ok: false,
      configured: true,
      code: 'MISSING_REFERENCE',
      message: 'Transfer reference is required.'
    };
  }

  const res = await callPaystack('GET', `/transfer/verify/${encodeURIComponent(cleanRef)}`);
  if (!res.ok) return res;

  return {
    ok: true,
    configured: true,
    data: res.data
  };
}

/**
 * 8. Initiate a Paystack refund for disputed/cancelled transactions
 */
async function refundTransaction({ transactionReference, amountNgn = null, merchantNote = '' }) {
  if (!isConfigured()) {
    return unconfiguredResult('initiate Paystack refund');
  }

  const payload = {
    transaction: String(transactionReference || '').trim(),
    currency: 'NGN',
    merchant_note: String(merchantNote || 'Artreva dispute refund').slice(0, 250)
  };

  if (amountNgn && Number(amountNgn) > 0) {
    payload.amount = Math.round(Number(amountNgn) * 100);
  }

  return callPaystack('POST', '/refund', payload);
}

module.exports = {
  getProviderStatus,
  isConfigured,
  verifyWebhookSignature,
  signBankVerificationProof,
  verifyBankVerificationProof,
  listNigerianBanks,
  resolveBankAccount,
  createTransferRecipient,
  initializeTransaction,
  verifyTransaction,
  initiateTransfer,
  verifyTransfer,
  refundTransaction
};
