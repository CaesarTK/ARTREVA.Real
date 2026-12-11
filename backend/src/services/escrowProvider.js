const crypto = require('crypto');

/**
 * Artreva Escrow Payment Provider Adapter
 * -------------------------------------------------------------------------
 * The live escrow provider has not yet been selected. This module defines
 * the server-side integration contract for an escrow provider that supports:
 *   - Full upfront customer payments
 *   - Holding funds in regulated escrow (never in Artreva's ordinary bank account)
 *   - Conditional release to artist upon verified delivery satisfaction
 *   - Refunds and dispute holds
 *   - Commission deduction on release
 *   - Artist bank verification & payouts/withdrawals
 *   - Signed server-to-server webhooks
 *
 * Configuration (.env):
 *   ESCROW_PROVIDER_NAME=<provider identifier>
 *   ESCROW_PROVIDER_BASE_URL=<provider HTTPS API base URL>
 *   ESCROW_PROVIDER_PUBLIC_KEY=<provider public key>
 *   ESCROW_PROVIDER_SECRET_KEY=<provider secret API key>
 *   ESCROW_WEBHOOK_SECRET=<provider webhook HMAC signing secret>
 */

function getConfig() {
  return {
    providerName: (process.env.ESCROW_PROVIDER_NAME || '').trim(),
    baseUrl: (process.env.ESCROW_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, ''),
    publicKey: (process.env.ESCROW_PROVIDER_PUBLIC_KEY || '').trim(),
    secretKey: (process.env.ESCROW_PROVIDER_SECRET_KEY || '').trim(),
    webhookSecret: (process.env.ESCROW_WEBHOOK_SECRET || '').trim()
  };
}

function getProviderStatus() {
  const cfg = getConfig();
  const missing = [];
  if (!cfg.providerName) missing.push('ESCROW_PROVIDER_NAME');
  if (!cfg.baseUrl) missing.push('ESCROW_PROVIDER_BASE_URL');
  if (!cfg.secretKey) missing.push('ESCROW_PROVIDER_SECRET_KEY');
  if (!cfg.webhookSecret) missing.push('ESCROW_WEBHOOK_SECRET');

  return {
    configured: missing.length === 0,
    providerName: cfg.providerName || null,
    publicKeyConfigured: Boolean(cfg.publicKey),
    webhookConfigured: Boolean(cfg.webhookSecret),
    missingEnvVars: missing
  };
}

function isConfigured() {
  return getProviderStatus().configured;
}

function unconfiguredResult(actionLabel) {
  const status = getProviderStatus();
  return {
    ok: false,
    configured: false,
    code: 'ESCROW_PROVIDER_NOT_CONFIGURED',
    message: `Cannot ${actionLabel}: Escrow payment provider is not yet configured. Add ${status.missingEnvVars.join(', ')} to server environment variables (.env) before processing live funds.`,
    providerStatus: status
  };
}

/**
 * Verifies an incoming payment-provider webhook payload using HMAC-SHA256
 * and constant-time comparison.
 */
function verifyWebhookSignature(rawBody, signatureHeader) {
  const cfg = getConfig();
  if (!cfg.webhookSecret) {
    return {
      valid: false,
      reason: 'ESCROW_WEBHOOK_SECRET is not configured on the server'
    };
  }

  const provided = String(signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (!provided || !rawBody) {
    return {
      valid: false,
      reason: 'Missing webhook signature or request body'
    };
  }

  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expectedHex = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(bodyBuf)
    .digest('hex');

  const providedBuf = Buffer.from(provided.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Invalid webhook signature' };
  }

  const matches = crypto.timingSafeEqual(providedBuf, expectedBuf);
  return matches
    ? { valid: true }
    : { valid: false, reason: 'Invalid webhook signature' };
}

async function callProviderApi(endpointPath, payload) {
  const cfg = getConfig();
  if (!/^https:\/\/.+/i.test(cfg.baseUrl)) {
    return {
      ok: false,
      configured: false,
      code: 'INVALID_PROVIDER_BASE_URL',
      message: 'ESCROW_PROVIDER_BASE_URL must be a valid HTTPS URL.'
    };
  }

  try {
    const response = await fetch(`${cfg.baseUrl}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.secretKey}`
      },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        code: data.code || 'PROVIDER_API_ERROR',
        message: data.message || `Escrow provider rejected request (${response.status}).`,
        raw: data
      };
    }

    return {
      ok: true,
      configured: true,
      data
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      code: 'PROVIDER_NETWORK_ERROR',
      message: `Unable to reach escrow provider API: ${err?.message || 'Network error'}`
    };
  }
}

/**
 * 1. Create full upfront escrow checkout intent (held until release conditions are met)
 */
async function createEscrowHoldIntent({
  reference,
  orderId,
  clientId,
  clientEmail,
  artistId,
  amountNgn,
  commissionRatePercent,
  callbackUrl
}) {
  if (!isConfigured()) {
    return unconfiguredResult('initialize upfront escrow checkout');
  }

  return callProviderApi('/escrow/payments/initialize', {
    reference,
    amount: amountNgn,
    currency: 'NGN',
    payment_type: 'full_upfront_escrow',
    allow_partial: false,
    customer: { id: clientId, email: clientEmail },
    beneficiary: { artist_id: artistId },
    escrow: {
      order_id: orderId,
      hold_until_release: true,
      commission_percent_on_release: commissionRatePercent
    },
    callback_url: callbackUrl || ''
  });
}

/**
 * 2. Request conditional escrow release after verified artwork delivery & customer satisfaction
 */
async function initiateEscrowRelease({
  escrowReference,
  paymentReference,
  orderId,
  artistId,
  grossAmountNgn,
  commissionAmountNgn,
  artistNetAmountNgn
}) {
  if (!isConfigured()) {
    return unconfiguredResult('initiate escrow release');
  }

  return callProviderApi('/escrow/releases', {
    escrow_reference: escrowReference,
    payment_reference: paymentReference,
    order_id: orderId,
    artist_id: artistId,
    gross_amount: grossAmountNgn,
    platform_commission: commissionAmountNgn,
    artist_net_amount: artistNetAmountNgn,
    currency: 'NGN'
  });
}

/**
 * 3. Request escrow refund to customer upon admin dispute resolution
 */
async function initiateRefund({
  escrowReference,
  paymentReference,
  orderId,
  amountNgn,
  reason
}) {
  if (!isConfigured()) {
    return unconfiguredResult('initiate escrow refund');
  }

  return callProviderApi('/escrow/refunds', {
    escrow_reference: escrowReference,
    payment_reference: paymentReference,
    order_id: orderId,
    amount: amountNgn,
    currency: 'NGN',
    reason
  });
}

/**
 * 4. Verify artist payout bank account via provider
 */
async function verifyBankAccount({ bankName, bankCode, accountNumber, accountName }) {
  if (!isConfigured()) {
    return unconfiguredResult('verify artist bank account');
  }

  return callProviderApi('/payouts/bank-accounts/verify', {
    bank_name: bankName,
    bank_code: bankCode || '',
    account_number: accountNumber,
    account_name: accountName
  });
}

/**
 * 5. Initiate artist withdrawal payout strictly from verified Available Balance
 */
async function initiatePayout({
  withdrawalReference,
  artistId,
  amountNgn,
  bankAccount
}) {
  if (!isConfigured()) {
    return unconfiguredResult('process artist withdrawal payout');
  }

  return callProviderApi('/payouts/transfers', {
    reference: withdrawalReference,
    artist_id: artistId,
    amount: amountNgn,
    currency: 'NGN',
    destination: {
      bank_name: bankAccount.bankName,
      bank_code: bankAccount.bankCode || '',
      account_number: bankAccount.accountNumber,
      account_name: bankAccount.accountName
    }
  });
}

module.exports = {
  getProviderStatus,
  isConfigured,
  verifyWebhookSignature,
  createEscrowHoldIntent,
  initiateEscrowRelease,
  initiateRefund,
  verifyBankAccount,
  initiatePayout
};
