const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  isThirdPartyPayoutRestriction,
  shouldQueueManualPayoutFallback,
  validateAnyPayoutAccountInput
} = require('../src/utils/payoutHelpers');

const paystackService = require('../src/services/paystackService');
const ledgerStore = require('../src/utils/ledgerStore');
const { supabaseAdmin } = require('../src/config/supabase');
const financeController = require('../src/controllers/financeController');

function createMockRes() {
  const res = {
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
    }
  };
  return res;
}

test('isThirdPartyPayoutRestriction detects Paystack Starter Business and third-party payout errors', () => {
  assert.equal(
    isThirdPartyPayoutRestriction({
      ok: false,
      configured: true,
      code: 'PAYSTACK_REQUEST_FAILED',
      message: 'You cannot initiate third party payouts as a starter business'
    }),
    true
  );
  assert.equal(
    isThirdPartyPayoutRestriction({
      ok: false,
      configured: true,
      message: 'Cannot initiate withdrawal via third party as a starter business'
    }),
    true
  );
  assert.equal(
    isThirdPartyPayoutRestriction({
      ok: false,
      configured: false,
      code: 'PAYSTACK_NOT_CONFIGURED',
      message: 'PAYSTACK_SECRET_KEY is missing'
    }),
    true
  );
  assert.equal(
    isThirdPartyPayoutRestriction({
      ok: true,
      configured: true,
      message: 'Transfer has been queued'
    }),
    false
  );
});

test('shouldQueueManualPayoutFallback queues on starter business, unconfigured key, or custom account without recipientCode', () => {
  const starterRes = shouldQueueManualPayoutFallback(
    { ok: false, configured: true, message: 'You cannot initiate third party payouts as a starter business' },
    { bankName: 'GTBank', accountNumber: '0123456789', recipientCode: 'RCP_123' }
  );
  assert.equal(starterRes.fallback, true);
  assert.equal(starterRes.reason, 'starter_business_third_party_restriction');

  const manualAcctRes = shouldQueueManualPayoutFallback(
    null,
    { bankName: 'OPay Digital Bank', accountNumber: '8012345678', recipientCode: '' }
  );
  assert.equal(manualAcctRes.fallback, true);
  assert.equal(manualAcctRes.reason, 'no_paystack_recipient');

  const successRes = shouldQueueManualPayoutFallback(
    { ok: true, configured: true, data: { transferCode: 'TRF_abc', status: 'pending' } },
    { bankName: 'GTBank', accountNumber: '0123456789', recipientCode: 'RCP_123' }
  );
  assert.equal(successRes.fallback, false);
});

test('validateAnyPayoutAccountInput accepts any valid commercial, fintech, or custom payout account', () => {
  const nigerian = validateAnyPayoutAccountInput({
    bankName: 'OPay Digital Services',
    accountNumber: '8012 345 678',
    accountName: 'Adaeze Artist'
  });
  assert.equal(nigerian.ok, true);
  assert.equal(nigerian.data.accountNumber, '8012345678');
  assert.equal(nigerian.data.isNigerian10Digit, true);

  const customIntl = validateAnyPayoutAccountInput({
    bankName: 'Wise Multi-Currency',
    accountNumber: 'GB29 NWBK 6016 1331 9268 19',
    accountName: 'Adaeze Artist',
    routingDetails: 'SWIFT: TRWIGB2L'
  });
  assert.equal(customIntl.ok, true);
  assert.equal(customIntl.data.accountNumber, 'GB29NWBK60161331926819');
  assert.equal(customIntl.data.routingDetails, 'SWIFT: TRWIGB2L');

  const invalid = validateAnyPayoutAccountInput({
    bankName: 'A',
    accountNumber: '12',
    accountName: ''
  });
  assert.equal(invalid.ok, false);
});

test('end-to-end withdrawal initiation succeeds for any account and on Paystack Starter Business restriction', async () => {
  const dataDir = path.join(__dirname, '..', 'data');
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'artreva-test-backup-'));
  fs.cpSync(dataDir, backupDir, { recursive: true });

  // Stub Supabase single-artist lookup & paystackService methods cleanly
  const origFrom = supabaseAdmin.from;
  const origIsConfigured = paystackService.isConfigured;
  const origListBanks = paystackService.listNigerianBanks;
  const origResolveBank = paystackService.resolveBankAccount;
  const origCreateRecipient = paystackService.createTransferRecipient;
  const origInitiateTransfer = paystackService.initiateTransfer;

  const testUserId = 'test-artist-user-001';
  const testArtistId = 'test-artist-001';
  const mockArtist = {
    id: testArtistId,
    user_id: testUserId,
    artist_name: 'Adaeze Studio',
    account_name: 'Adaeze Okafor',
    application_status: 'approved',
    is_available: true
  };

  try {
    supabaseAdmin.from = (table) => {
      if (table === 'artists') {
        return {
          select() { return this; },
          eq() { return this; },
          async single() { return { data: mockArtist, error: null }; }
        };
      }
      return origFrom.call(supabaseAdmin, table);
    };

    // 1) Save ANY custom fintech/bank account manually (without needing Paystack bank code or NUBAN resolution)
    const saveManualReq = {
      user: { id: testUserId },
      body: {
        manualEntry: true,
        bankName: 'OPay Digital Services',
        accountNumber: '8012345678',
        accountName: 'Adaeze Okafor',
        routingDetails: 'Mobile Wallet Payout'
      }
    };
    const saveManualRes = createMockRes();
    await financeController.saveArtistBankAccount(saveManualReq, saveManualRes);
    assert.equal(saveManualRes.statusCode, 200);
    assert.equal(saveManualRes.body.success, true);
    assert.equal(saveManualRes.body.wallet.bankVerificationStatus, 'Saved');
    assert.equal(saveManualRes.body.wallet.bankAccount.bankName, 'OPay Digital Services');

    // Credit artist Available Balance for withdrawal testing
    await ledgerStore.mutateArtistWallet(testArtistId, (w) => {
      w.availableBalance = 50000;
      w.totalEarnings = 50000;
      return w;
    });

    // 2) Initiate withdrawal to custom saved account -> succeeds & queues cleanly
    const wdrManualReq = { user: { id: testUserId }, body: { amountNgn: 15000 } };
    const wdrManualRes = createMockRes();
    await financeController.requestWithdrawal(wdrManualReq, wdrManualRes);
    assert.equal(wdrManualRes.statusCode, 201);
    assert.equal(wdrManualRes.body.success, true);
    assert.equal(wdrManualRes.body.withdrawal.status, 'Pending');
    assert.equal(wdrManualRes.body.withdrawal.payoutChannel, 'direct_payout_queue');
    assert.equal(wdrManualRes.body.wallet.availableBalance, 35000);
    assert.equal(wdrManualRes.body.wallet.pendingWithdrawalBalance, 15000);

    // 3) Simulate Paystack configured as a Starter Business:
    // resolve succeeds, createTransferRecipient fails with starter business OR succeeds while initiateTransfer fails with starter business
    paystackService.isConfigured = () => true;
    paystackService.listNigerianBanks = async () => ({
      ok: true,
      banks: [{ code: '058', name: 'Guaranty Trust Bank', category: 'commercial' }]
    });
    paystackService.resolveBankAccount = async () => ({
      ok: true,
      data: { accountName: 'ADAEZE OKAFOR', accountNumber: '0123456789' }
    });
    paystackService.createTransferRecipient = async () => ({
      ok: true,
      configured: true,
      data: { recipientCode: 'RCP_STARTER_TEST' }
    });
    paystackService.initiateTransfer = async () => ({
      ok: false,
      configured: true,
      code: 'PAYSTACK_REQUEST_FAILED',
      message: 'You cannot initiate third party payouts as a starter business'
    });

    const savePsReq = {
      user: { id: testUserId },
      body: {
        bankCode: '058',
        bankName: 'Guaranty Trust Bank',
        accountNumber: '0123456789'
      }
    };
    const savePsRes = createMockRes();
    await financeController.saveArtistBankAccount(savePsReq, savePsRes);
    assert.equal(savePsRes.statusCode, 200);
    assert.equal(savePsRes.body.success, true);
    assert.equal(savePsRes.body.wallet.bankVerificationStatus, 'Verified');

    // Now request withdrawal when Paystack rejects due to starter business third-party payout restriction!
    const wdrStarterReq = { user: { id: testUserId }, body: { amountNgn: 10000 } };
    const wdrStarterRes = createMockRes();
    await financeController.requestWithdrawal(wdrStarterReq, wdrStarterRes);
    assert.equal(wdrStarterRes.statusCode, 201);
    assert.equal(wdrStarterRes.body.success, true);
    assert.equal(wdrStarterRes.body.withdrawal.status, 'Pending');
    assert.equal(wdrStarterRes.body.withdrawal.payoutChannel, 'direct_payout_queue');
    assert.equal(wdrStarterRes.body.withdrawal.fallbackReason, 'starter_business_third_party_restriction');
    assert.equal(wdrStarterRes.body.wallet.availableBalance, 25000);
    assert.equal(wdrStarterRes.body.wallet.pendingWithdrawalBalance, 25000);

    // 4) Admin completes first withdrawal -> updates totalWithdrawn & pendingWithdrawalBalance
    const completeRes = createMockRes();
    await financeController.adminCompleteWithdrawal(
      { admin: { id: 'admin-1' }, params: { id: wdrManualRes.body.withdrawal.reference }, body: { payoutReference: 'NIP-999' } },
      completeRes
    );
    assert.equal(completeRes.statusCode, 200);
    assert.equal(completeRes.body.withdrawal.status, 'Successful');

    // 5) Admin refunds second withdrawal -> returns funds to availableBalance
    const rejectRes = createMockRes();
    await financeController.adminRejectWithdrawal(
      { admin: { id: 'admin-1' }, params: { id: wdrStarterRes.body.withdrawal.reference }, body: { reason: 'Test refund' } },
      rejectRes
    );
    assert.equal(rejectRes.statusCode, 200);
    assert.equal(rejectRes.body.withdrawal.status, 'Failed');

    const finalWallet = await ledgerStore.ensureArtistWallet(testArtistId, testUserId);
    assert.equal(finalWallet.totalWithdrawn, 15000);
    assert.equal(finalWallet.availableBalance, 35000);
    assert.equal(finalWallet.pendingWithdrawalBalance, 0);
  } finally {
    supabaseAdmin.from = origFrom;
    paystackService.isConfigured = origIsConfigured;
    paystackService.listNigerianBanks = origListBanks;
    paystackService.resolveBankAccount = origResolveBank;
    paystackService.createTransferRecipient = origCreateRecipient;
    paystackService.initiateTransfer = origInitiateTransfer;

    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.cpSync(backupDir, dataDir, { recursive: true });
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});
