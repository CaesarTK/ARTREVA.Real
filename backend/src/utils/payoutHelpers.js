function extractProviderMessage(result) {
  if (!result || typeof result !== 'object') return '';
  return String(
    result.message ||
    result.raw?.message ||
    result.data?.message ||
    ''
  ).trim();
}

/**
 * Detects Paystack Starter Business / third-party payout / transfer-disabled errors
 * as well as unconfigured Paystack keys so artist withdrawals can still be initiated
 * via the direct payout queue instead of failing.
 */
function isThirdPartyPayoutRestriction(result) {
  if (!result || typeof result !== 'object') return true;
  if (result.configured === false || result.code === 'PAYSTACK_NOT_CONFIGURED') {
    return true;
  }

  const msg = extractProviderMessage(result);
  if (!msg) return false;

  return (
    /starter\s*business/i.test(msg) ||
    /third[\s-]*party/i.test(msg) ||
    /payouts?.*(?:cannot|unable|not\s+(?:allowed|enabled|activated|supported)|disabled|restricted)/i.test(msg) ||
    /transfers?.*(?:cannot|unable|not\s+(?:allowed|enabled|activated|supported)|disabled|restricted)/i.test(msg) ||
    /not\s+allowed\s+to\s+(?:make|initiate)\s+(?:transfers?|payouts?|withdrawals?)/i.test(msg) ||
    /cannot\s+initiate/i.test(msg) ||
    /upgrade\s+your\s+(?:business|account)/i.test(msg)
  );
}

/**
 * Determines whether a withdrawal should fall back to Artreva's direct payout queue
 * instead of failing on Paystack Transfers API.
 */
function shouldQueueManualPayoutFallback(transferResult, bankAccount) {
  const hasRecipient = Boolean(String(bankAccount?.recipientCode || '').trim());
  if (!hasRecipient) {
    return {
      fallback: true,
      reason: 'no_paystack_recipient',
      note: 'Withdrawal queued for direct payout to your saved account.'
    };
  }

  if (!transferResult) {
    return {
      fallback: true,
      reason: 'provider_unavailable',
      note: 'Withdrawal queued for direct payout settlement.'
    };
  }

  if (transferResult.ok) {
    return { fallback: false, reason: '', note: '' };
  }

  if (transferResult.configured === false || transferResult.code === 'PAYSTACK_NOT_CONFIGURED') {
    return {
      fallback: true,
      reason: 'paystack_not_configured',
      note: 'Withdrawal queued for direct bank payout settlement.'
    };
  }

  if (isThirdPartyPayoutRestriction(transferResult)) {
    return {
      fallback: true,
      reason: 'starter_business_third_party_restriction',
      note: extractProviderMessage(transferResult) || 'Paystack starter business payout restriction bypassed via direct payout queue.'
    };
  }

  // Fallback for other Paystack transfer-level blockers (e.g., merchant balance / OTP / network outage)
  // after the artist's internal Available Balance was already verified & reserved.
  return {
    fallback: true,
    reason: 'paystack_transfer_unavailable',
    note: extractProviderMessage(transferResult) || 'Paystack transfer unavailable; withdrawal queued for direct payout.'
  };
}

/**
 * Validates any payout account entered by an artist (Nigerian NUBAN, mobile fintech wallet,
 * microfinance bank, or custom/international account).
 */
function validateAnyPayoutAccountInput(body = {}) {
  const bankName = String(body.bankName || '').trim().replace(/\s+/g, ' ');
  const bankCode = String(body.bankCode || '').trim().slice(0, 32);
  const accountNumber = String(body.accountNumber || '').trim().replace(/\s+/g, '');
  const accountName = String(body.accountName || '').trim().replace(/\s+/g, ' ');
  const accountType = String(body.accountType || 'manual').trim().slice(0, 40) || 'manual';
  const routingDetails = String(body.routingDetails || '').trim().slice(0, 120);

  if (bankName.length < 2 || bankName.length > 120) {
    return {
      ok: false,
      message: 'Please enter a valid bank or payout institution name (2–120 characters).'
    };
  }

  if (!/^[A-Za-z0-9-]{4,40}$/.test(accountNumber)) {
    return {
      ok: false,
      message: 'Please enter a valid account number or wallet ID (4–40 letters or digits).'
    };
  }

  if (accountName.length < 2 || accountName.length > 120) {
    return {
      ok: false,
      message: 'Please enter the account holder name (2–120 characters).'
    };
  }

  return {
    ok: true,
    data: {
      bankName,
      bankCode,
      accountNumber,
      accountName,
      accountType,
      routingDetails,
      isNigerian10Digit: /^\d{10}$/.test(accountNumber)
    }
  };
}

module.exports = {
  extractProviderMessage,
  isThirdPartyPayoutRestriction,
  shouldQueueManualPayoutFallback,
  validateAnyPayoutAccountInput
};
