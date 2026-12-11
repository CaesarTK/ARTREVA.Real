const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { computeFinancialBreakdown, resolveDateRange, buildFinancialCsvReport } = require('../src/utils/revenueCalculator');
const ledgerStore = require('../src/utils/ledgerStore');
const subscriptionStore = require('../src/utils/subscriptionStore');
const paystackService = require('../src/services/paystackService');
const financeController = require('../src/controllers/financeController');
const { supabaseAdmin } = require('../src/config/supabase');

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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'artreva-finrev-test-'));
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

test('computeFinancialBreakdown strictly separates Commission + Subscription Revenue from Artist Earnings & excludes trials/pending/refunds', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');

  const payments = [
    { reference: 'PAY-1', orderId: 'ord-1', clientId: 'c1', clientName: 'Bola', artistId: 'a1', artistName: 'Free Artist', amountNgn: 100000, status: 'confirmed', confirmedAt: '2026-12-10T10:00:00Z' },
    { reference: 'PAY-2', orderId: 'ord-2', clientId: 'c2', clientName: 'Chinedu', artistId: 'a2', artistName: 'Pro Artist', amountNgn: 200000, status: 'confirmed', confirmedAt: '2026-12-08T10:00:00Z' },
    { reference: 'PAY-3', orderId: 'ord-3', clientId: 'c3', clientName: 'Dara', artistId: 'a1', artistName: 'Free Artist', amountNgn: 80000, status: 'confirmed', confirmedAt: '2026-12-09T10:00:00Z' },
    { reference: 'PAY-4', orderId: 'ord-4', clientId: 'c4', clientName: 'Efe', artistId: 'a2', artistName: 'Pro Artist', amountNgn: 150000, status: 'confirmed', confirmedAt: '2026-11-15T10:00:00Z' },
    { reference: 'PAY-5', orderId: 'ord-5', clientId: 'c5', clientName: 'Femi', artistId: 'a1', artistName: 'Free Artist', amountNgn: 50000, status: 'pending', createdAt: '2026-12-10T10:00:00Z' }
  ];

  const settlements = [
    // Free artist completed order: 5% of 100,000 = 5,000 commission (95,000 artist net)
    { reference: 'STL-1', paymentReference: 'PAY-1', orderId: 'ord-1', artistId: 'a1', clientId: 'c1', grossAmountNgn: 100000, commissionRatePercent: 5, commissionAmountNgn: 5000, artistNetAmountNgn: 95000, status: 'eligible_for_payout', releasedAt: '2026-12-10T15:00:00Z' },
    // Pro artist completed order: 3% of 200,000 = 6,000 commission (194,000 artist net)
    { reference: 'STL-2', paymentReference: 'PAY-2', orderId: 'ord-2', artistId: 'a2', clientId: 'c2', grossAmountNgn: 200000, commissionRatePercent: 3, commissionAmountNgn: 6000, artistNetAmountNgn: 194000, status: 'released', releasedAt: '2026-12-08T15:00:00Z' },
    // Still pending delivery (NOT Artreva commission revenue yet!)
    { reference: 'STL-3', paymentReference: 'PAY-3', orderId: 'ord-3', artistId: 'a1', clientId: 'c3', grossAmountNgn: 80000, status: 'pending_earnings', createdAt: '2026-12-09T10:00:00Z' },
    // Refunded order in November (must NOT count as commission revenue, must appear in Refunds & Reversals)
    { reference: 'STL-4', paymentReference: 'PAY-4', orderId: 'ord-4', artistId: 'a2', clientId: 'c4', grossAmountNgn: 150000, status: 'refunded', refundedAt: '2026-11-20T12:00:00Z' }
  ];

  const subscriptionPayments = [
    // Valid confirmed Reva Pro subscription payment in Dec
    { id: 's1', reference: 'ART-SUB-1', artistId: 'a2', artistName: 'Pro Artist', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'confirmed', paidAt: '2026-12-05T10:00:00Z' },
    // Duplicate reference must not double-count
    { id: 's1-dup', reference: 'ART-SUB-1', artistId: 'a2', artistName: 'Pro Artist', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'confirmed', paidAt: '2026-12-05T10:00:00Z' },
    // Valid confirmed Reva Pro payment in Nov
    { id: 's2', reference: 'ART-SUB-2', artistId: 'a3', artistName: 'Other Pro', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'confirmed', paidAt: '2026-11-12T09:00:00Z' },
    // Pending / failed / abandoned / trial / refunded -> MUST BE EXCLUDED
    { id: 's3', reference: 'ART-SUB-PEND', artistId: 'a1', artistName: 'Free Artist', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'awaiting_paystack_confirmation', createdAt: '2026-12-10T10:00:00Z' },
    { id: 's4', reference: 'ART-SUB-FAIL', artistId: 'a1', artistName: 'Free Artist', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'failed', createdAt: '2026-12-10T10:00:00Z' },
    { id: 's5', reference: 'ART-SUB-REF', artistId: 'a4', artistName: 'Refunded Pro', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'refunded', paidAt: '2026-12-04T10:00:00Z', refundedAt: '2026-12-06T10:00:00Z' },
    { id: 's6', reference: 'ART-SUB-TRIAL', artistId: 'a5', artistName: 'Trial Artist', planSlug: 'reva_pro', planName: 'Reva Pro', amountNgn: 15000, status: 'confirmed', isTrial: true, paidAt: '2026-12-03T10:00:00Z' }
  ];

  const withdrawals = [
    { id: 'w1', reference: 'WD-1', artistId: 'a2', artistName: 'Pro Artist', amountNgn: 194000, status: 'Successful', completedAt: '2026-12-10T18:00:00Z' }
  ];

  // 1. All-time check
  const allTime = computeFinancialBreakdown({
    payments,
    settlements,
    subscriptionPayments,
    withdrawals,
    dateFilterParams: { period: 'all', now }
  });

  // Commissions: 5,000 + 6,000 = 11,000 (2 transactions)
  assert.equal(allTime.revenueSummary.commissionRevenueNgn, 11000);
  assert.equal(allTime.revenueSummary.commissionTransactionCount, 2);
  // Subscriptions: 15,000 (Dec) + 15,000 (Nov) = 30,000 (2 transactions; pending/failed/refunded/trial/dup excluded)
  assert.equal(allTime.revenueSummary.subscriptionRevenueNgn, 30000);
  assert.equal(allTime.revenueSummary.subscriptionTransactionCount, 2);
  // Total = 11,000 + 30,000 = 41,000 (NOT gross payments 530k, NOT withdrawals 194k!)
  assert.equal(allTime.revenueSummary.totalRevenueNgn, 41000);
  // Refunds & Reversals: 1 order refund (150k) + 1 subscription refund (15k)
  assert.equal(allTime.refundsAndReversals.length, 2);

  // 2. "This Month" (Dec 2026) filter check
  const thisMonth = computeFinancialBreakdown({
    payments,
    settlements,
    subscriptionPayments,
    withdrawals,
    dateFilterParams: { period: 'this_month', now }
  });
  assert.equal(thisMonth.revenueSummary.commissionRevenueNgn, 11000);
  assert.equal(thisMonth.revenueSummary.subscriptionRevenueNgn, 15000);
  assert.equal(thisMonth.revenueSummary.totalRevenueNgn, 26000);
  assert.equal(thisMonth.refundsAndReversals.length, 1);

  // 3. "Last Month" (Nov 2026) filter check
  const lastMonth = computeFinancialBreakdown({
    payments,
    settlements,
    subscriptionPayments,
    withdrawals,
    dateFilterParams: { period: 'last_month', now }
  });
  assert.equal(lastMonth.revenueSummary.commissionRevenueNgn, 0);
  assert.equal(lastMonth.revenueSummary.subscriptionRevenueNgn, 15000);
  assert.equal(lastMonth.revenueSummary.totalRevenueNgn, 15000);
  assert.equal(lastMonth.refundsAndReversals.length, 1);

  // 4. Custom range Dec 9 - Dec 11
  const customRange = computeFinancialBreakdown({
    payments,
    settlements,
    subscriptionPayments,
    withdrawals,
    dateFilterParams: { period: 'custom', startDate: '2026-12-09', endDate: '2026-12-11', now }
  });
  assert.equal(customRange.revenueSummary.commissionRevenueNgn, 5000);
  assert.equal(customRange.revenueSummary.subscriptionRevenueNgn, 0);
  assert.equal(customRange.revenueSummary.totalRevenueNgn, 5000);
});

test('getAdminFinancialOverview + webhook subscription refund + CSV formula protection work end-to-end', async () => {
  const storeEnv = createIsolatedStoreDir();
  const origFrom = supabaseAdmin.from;
  const origVerifySig = paystackService.verifyWebhookSignature;

  try {
    supabaseAdmin.from = (table) => {
      if (table === 'commissions' || table === 'artists') {
        return {
          select() { return this; },
          order() { return Promise.resolve({ data: [], error: null }); },
          then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); }
        };
      }
      return origFrom.call(supabaseAdmin, table);
    };
    paystackService.verifyWebhookSignature = () => ({ valid: true });

    const nowIso = new Date().toISOString();
    await ledgerStore.mutatePayments(async (list) => {
      list.push({
        reference: 'ORD-PAY-1',
        orderId: 'order-1',
        clientId: 'client-1',
        clientName: '=HYPERLINK("bad")',
        artistId: 'art-1',
        artistName: 'Kemi Studio',
        amountNgn: 100000,
        status: 'confirmed',
        confirmedAt: nowIso,
        createdAt: nowIso
      });
    });
    await ledgerStore.mutateEscrows(async (list) => {
      list.push({
        reference: 'STL-1',
        paymentReference: 'ORD-PAY-1',
        orderId: 'order-1',
        artistId: 'art-1',
        clientId: 'client-1',
        grossAmountNgn: 100000,
        commissionRatePercent: 3,
        commissionAmountNgn: 3000,
        artistNetAmountNgn: 97000,
        status: 'eligible_for_payout',
        releasedAt: nowIso,
        createdAt: nowIso
      });
    });
    await subscriptionStore.mutateSubscriptionPayments(async (list) => {
      list.push({
        id: 'sp-1',
        reference: 'ART-SUB-LIVE-1',
        artistId: 'art-1',
        artistName: 'Kemi Studio',
        planSlug: 'reva_pro',
        planName: 'Reva Pro',
        amountNgn: 12000,
        status: 'confirmed',
        paidAt: nowIso,
        createdAt: nowIso
      });
      list.push({
        id: 'sp-2',
        reference: 'ART-SUB-LIVE-2',
        artistId: 'art-2',
        artistName: 'Tunde Studio',
        planSlug: 'reva_pro',
        planName: 'Reva Pro',
        amountNgn: 12000,
        status: 'confirmed',
        paidAt: nowIso,
        createdAt: nowIso
      });
    });

    // 1. Overview before refund: Commission = 3,000, Subscription = 24,000, Total = 27,000
    const res1 = createMockRes();
    await financeController.getAdminFinancialOverview({ query: { period: 'this_month' } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.revenueSummary.commissionRevenueNgn, 3000);
    assert.equal(res1.body.revenueSummary.subscriptionRevenueNgn, 24000);
    assert.equal(res1.body.revenueSummary.totalRevenueNgn, 27000);
    assert.ok(Array.isArray(res1.body.revenueSeries) && res1.body.revenueSeries.length > 0);

    // 2. Paystack refund webhook refunds ART-SUB-LIVE-2
    const hookRes = createMockRes();
    await financeController.handlePaystackWebhook(
      {
        headers: { 'x-paystack-signature': 'sig' },
        rawBody: Buffer.from('{}'),
        body: {
          event: 'refund.processed',
          data: { transaction_reference: 'ART-SUB-LIVE-2' }
        }
      },
      hookRes
    );
    assert.equal(hookRes.statusCode, 200);

    // 3. Overview after refund: Commission = 3,000, Subscription = 12,000, Total = 15,000
    const res2 = createMockRes();
    await financeController.getAdminFinancialOverview({ query: { period: 'this_month' } }, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.revenueSummary.commissionRevenueNgn, 3000);
    assert.equal(res2.body.revenueSummary.subscriptionRevenueNgn, 12000);
    assert.equal(res2.body.revenueSummary.totalRevenueNgn, 15000);
    assert.equal(res2.body.refundsAndReversals.length, 1);
    assert.equal(res2.body.refundsAndReversals[0].reference, 'ART-SUB-LIVE-2');

    // 4. CSV export neutralizes dangerous spreadsheet prefixes and includes revenue rows
    const csvRes = createMockRes();
    await financeController.exportAdminFinancialReport({ query: { period: 'this_month', section: 'overview' } }, csvRes);
    assert.equal(csvRes.statusCode, 200);
    assert.ok(String(csvRes.body).includes('Total Artreva Revenue (Commission + Subscription),15000'));
    assert.ok(String(csvRes.body).includes("'=HYPERLINK"));
  } finally {
    supabaseAdmin.from = origFrom;
    paystackService.verifyWebhookSignature = origVerifySig;
    cleanupIsolatedStoreDir(storeEnv);
  }
});
