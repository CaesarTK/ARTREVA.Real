function parseDayStartMs(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  }
  const t = new Date(clean).getTime();
  return Number.isFinite(t) ? t : null;
}

function parseDayEndMs(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
  }
  const t = new Date(clean).getTime();
  return Number.isFinite(t) ? t : null;
}

function resolveDateRange({ period = 'all', startDate = null, endDate = null, now = new Date() } = {}) {
  const cleanPeriod = String(period || 'all').trim().toLowerCase();
  const ref = now instanceof Date ? now : new Date(now);
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const d = ref.getUTCDate();

  let startMs = null;
  let endMs = null;
  let label = 'All Time';
  let granularity = 'month';
  let normalizedPeriod = cleanPeriod;

  if (cleanPeriod === 'today') {
    startMs = Date.UTC(y, m, d, 0, 0, 0, 0);
    endMs = Date.UTC(y, m, d, 23, 59, 59, 999);
    label = 'Today';
    granularity = 'day';
  } else if (cleanPeriod === '7d') {
    startMs = Date.UTC(y, m, d - 6, 0, 0, 0, 0);
    endMs = Date.UTC(y, m, d, 23, 59, 59, 999);
    label = 'Last 7 Days';
    granularity = 'day';
  } else if (cleanPeriod === '30d') {
    startMs = Date.UTC(y, m, d - 29, 0, 0, 0, 0);
    endMs = Date.UTC(y, m, d, 23, 59, 59, 999);
    label = 'Last 30 Days';
    granularity = 'day';
  } else if (cleanPeriod === 'this_month') {
    startMs = Date.UTC(y, m, 1, 0, 0, 0, 0);
    endMs = Date.UTC(y, m + 1, 0, 23, 59, 59, 999);
    label = 'This Month';
    granularity = 'day';
  } else if (cleanPeriod === 'last_month') {
    startMs = Date.UTC(y, m - 1, 1, 0, 0, 0, 0);
    endMs = Date.UTC(y, m, 0, 23, 59, 59, 999);
    label = 'Last Month';
    granularity = 'day';
  } else if (cleanPeriod === 'this_year') {
    startMs = Date.UTC(y, 0, 1, 0, 0, 0, 0);
    endMs = Date.UTC(y, 11, 31, 23, 59, 59, 999);
    label = 'This Year';
    granularity = 'month';
  } else if (cleanPeriod === 'custom') {
    const s = parseDayStartMs(startDate);
    const e = parseDayEndMs(endDate);
    if (s !== null && e !== null && e >= s) {
      startMs = s;
      endMs = e;
      label = `${new Date(s).toISOString().slice(0, 10)} to ${new Date(e).toISOString().slice(0, 10)}`;
      granularity = (e - s) <= 62 * 86400000 ? 'day' : 'month';
    } else if (s !== null) {
      startMs = s;
      endMs = Date.UTC(y, m, d, 23, 59, 59, 999);
      label = `From ${new Date(s).toISOString().slice(0, 10)}`;
      granularity = (endMs - startMs) <= 62 * 86400000 ? 'day' : 'month';
    } else if (e !== null) {
      startMs = null;
      endMs = e;
      label = `Up to ${new Date(e).toISOString().slice(0, 10)}`;
      granularity = 'month';
    } else {
      normalizedPeriod = 'all';
      label = 'All Time';
      granularity = 'month';
    }
  } else {
    normalizedPeriod = 'all';
    label = 'All Time';
    granularity = 'month';
  }

  return {
    period: normalizedPeriod,
    label,
    granularity,
    startMs,
    endMs,
    startDate: startMs !== null ? new Date(startMs).toISOString().slice(0, 10) : null,
    endDate: endMs !== null ? new Date(endMs).toISOString().slice(0, 10) : null
  };
}

function isWithinRange(dateInput, range) {
  if (!range || (range.startMs === null && range.endMs === null)) return true;
  if (!dateInput) return false;
  const ms = new Date(dateInput).getTime();
  if (!Number.isFinite(ms)) return false;
  if (range.startMs !== null && ms < range.startMs) return false;
  if (range.endMs !== null && ms > range.endMs) return false;
  return true;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatBucketKeyAndLabel(isoDate, granularity) {
  const dt = new Date(isoDate || Date.now());
  if (Number.isNaN(dt.getTime())) {
    return { key: 'unknown', label: 'Unknown' };
  }
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  const d = dt.getUTCDate();
  if (granularity === 'day') {
    const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[m]} ${d}`;
    return { key, label };
  }
  const key = `${y}-${String(m + 1).padStart(2, '0')}`;
  const label = `${MONTH_NAMES[m]} ${y}`;
  return { key, label };
}

function enumerateRangeBuckets(range) {
  if (!range || range.startMs === null || range.endMs === null) return [];
  const buckets = [];
  if (range.granularity === 'day') {
    const cur = new Date(range.startMs);
    cur.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(range.endMs);
    endDay.setUTCHours(0, 0, 0, 0);
    let safety = 0;
    while (cur.getTime() <= endDay.getTime() && safety < 95) {
      const { key, label } = formatBucketKeyAndLabel(cur.toISOString(), 'day');
      buckets.push({ key, label });
      cur.setUTCDate(cur.getUTCDate() + 1);
      safety += 1;
    }
  } else {
    const cur = new Date(range.startMs);
    cur.setUTCDate(1);
    cur.setUTCHours(0, 0, 0, 0);
    const endMonth = new Date(range.endMs);
    endMonth.setUTCDate(1);
    endMonth.setUTCHours(0, 0, 0, 0);
    let safety = 0;
    while (cur.getTime() <= endMonth.getTime() && safety < 48) {
      const { key, label } = formatBucketKeyAndLabel(cur.toISOString(), 'month');
      buckets.push({ key, label });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
      safety += 1;
    }
  }
  return buckets;
}

function isCompletedCommissionSettlement(settlement, paymentByOrderId, orderLedger) {
  if (!settlement) return false;
  const status = String(settlement.status || '').toLowerCase();
  if (status !== 'eligible_for_payout' && status !== 'released') return false;

  if (orderLedger) {
    const ls = String(orderLedger.settlementStatus || '').toLowerCase();
    const es = String(orderLedger.escrowStatus || '').toLowerCase();
    if (ls === 'refunded' || es === 'refunded' || orderLedger.refundedAt) {
      return false;
    }
  }

  const orderPayment = paymentByOrderId.get(String(settlement.orderId || ''));
  if (orderPayment && String(orderPayment.status || '').toLowerCase() !== 'confirmed') {
    return false;
  }

  return true;
}

function isSettledSubscriptionPayment(payment) {
  if (!payment) return false;
  const status = String(payment.status || '').toLowerCase();
  if (status !== 'confirmed') return false;
  if (payment.isTrial) return false;
  if (String(payment.planSlug || '').toLowerCase() === 'free') return false;
  if (payment.refundedAt || payment.reversedAt || payment.chargebackAt) return false;
  const amount = Number(payment.amountNgn || 0);
  if (!Number.isFinite(amount) || amount <= 0) return false;
  return true;
}

function isRefundedOrReversedSubscriptionPayment(payment) {
  if (!payment) return false;
  const status = String(payment.status || '').toLowerCase();
  return (
    status === 'refunded' ||
    status === 'reversed' ||
    status === 'chargeback' ||
    Boolean(payment.refundedAt || payment.reversedAt || payment.chargebackAt)
  );
}

function inferArtistPlanLabel(ratePercent, settlement) {
  if (settlement?.planName) return settlement.planName;
  const r = Number(ratePercent);
  if (r === 3) return 'Reva Pro (3%)';
  if (r === 5) return 'Reva Free (5%)';
  if (Number.isFinite(r)) return `Custom (${r}%)`;
  return 'Standard';
}

function computeFinancialBreakdown({
  payments = [],
  settlements = [],
  subscriptionPayments = [],
  withdrawals = [],
  orderLedgersMap = {},
  ordersMap = new Map(),
  artistNameById = new Map(),
  clientNameById = new Map(),
  dateFilterParams = {}
} = {}) {
  const dateFilter = resolveDateRange(dateFilterParams);

  const paymentByOrderId = new Map();
  const paymentByRef = new Map();
  for (const p of (Array.isArray(payments) ? payments : [])) {
    if (p.reference) paymentByRef.set(String(p.reference), p);
    const existing = paymentByOrderId.get(String(p.orderId || ''));
    if (!existing || (p.status === 'confirmed' && existing.status !== 'confirmed')) {
      paymentByOrderId.set(String(p.orderId || ''), p);
    }
  }

  // 1. Deduplicated Commission Transactions (cleared & non-refunded sales only)
  const seenCommissionOrders = new Set();
  const allCommissionTransactions = [];

  for (const s of (Array.isArray(settlements) ? settlements : [])) {
    const orderKey = String(s.orderId || s.reference || s.id || '');
    if (!orderKey || seenCommissionOrders.has(orderKey)) continue;

    const orderLedger = orderLedgersMap[String(s.orderId || '')] || null;
    if (!isCompletedCommissionSettlement(s, paymentByOrderId, orderLedger)) continue;

    seenCommissionOrders.add(orderKey);
    const grossAmountNgn = Math.max(0, Math.round(Number(s.grossAmountNgn || 0)));
    const rate = s.commissionRatePercent !== null && s.commissionRatePercent !== undefined
      ? Number(s.commissionRatePercent)
      : (orderLedger?.commissionRatePercent !== null && orderLedger?.commissionRatePercent !== undefined
        ? Number(orderLedger.commissionRatePercent)
        : (s.lockedCommissionRatePercent !== null && s.lockedCommissionRatePercent !== undefined
          ? Number(s.lockedCommissionRatePercent)
          : 5));
    const commissionAmountNgn = s.commissionAmountNgn !== null && s.commissionAmountNgn !== undefined
      ? Math.max(0, Math.round(Number(s.commissionAmountNgn)))
      : Math.round((grossAmountNgn * rate) / 100);
    const artistNetAmountNgn = s.artistNetAmountNgn !== null && s.artistNetAmountNgn !== undefined
      ? Math.max(0, Math.round(Number(s.artistNetAmountNgn)))
      : Math.max(0, grossAmountNgn - commissionAmountNgn);

    const ord = ordersMap instanceof Map ? ordersMap.get(String(s.orderId || '')) : null;
    const pay = paymentByRef.get(String(s.paymentReference || '')) || paymentByOrderId.get(String(s.orderId || ''));
    const txDate = s.releasedAt || orderLedger?.releasedAt || s.updatedAt || s.createdAt || pay?.confirmedAt || null;

    allCommissionTransactions.push({
      reference: s.reference || pay?.reference || `COMM-${orderKey}`,
      paymentReference: s.paymentReference || pay?.reference || null,
      orderId: s.orderId || null,
      artistId: s.artistId || ord?.artist_id || null,
      artistName: pay?.artistName || ord?.artist_name || artistNameById.get(String(s.artistId || '')) || 'Artist',
      clientId: s.clientId || ord?.client_id || null,
      clientName: pay?.clientName || ord?.client_name || clientNameById.get(String(s.clientId || '')) || 'Customer',
      transactionType: 'Artwork Sale Commission',
      planLabel: inferArtistPlanLabel(rate, s),
      grossAmountNgn,
      commissionRatePercent: rate,
      commissionAmountNgn,
      artistNetAmountNgn,
      status: s.status === 'released' ? 'Released' : 'Settled',
      date: txDate
    });
  }

  allCommissionTransactions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  // 2. Deduplicated Subscription Transactions
  const seenSubRefs = new Set();
  const allSubscriptionTransactions = [];
  for (const sp of (Array.isArray(subscriptionPayments) ? subscriptionPayments : [])) {
    const ref = String(sp.reference || sp.id || '');
    if (!ref || seenSubRefs.has(ref)) continue;
    seenSubRefs.add(ref);
    allSubscriptionTransactions.push({
      id: sp.id || ref,
      reference: ref,
      artistId: sp.artistId || null,
      userId: sp.userId || null,
      artistName: sp.artistName || artistNameById.get(String(sp.artistId || '')) || 'Artist',
      artistEmail: sp.artistEmail || '',
      planSlug: sp.planSlug || 'reva_pro',
      planName: sp.planName || 'Reva Pro',
      transactionType: 'Subscription Payment',
      amountNgn: Math.max(0, Math.round(Number(sp.amountNgn || 0))),
      status: sp.status || 'pending',
      confirmedVia: sp.confirmedVia || null,
      paystackChannel: sp.paystackChannel || null,
      paystackTransactionId: sp.paystackTransactionId || null,
      periodStart: sp.periodStart || null,
      periodEnd: sp.periodEnd || null,
      date: sp.paidAt || sp.createdAt || null,
      isTrial: Boolean(sp.isTrial),
      refundedAt: sp.refundedAt || null,
      reversedAt: sp.reversedAt || null,
      countsAsRevenue: isSettledSubscriptionPayment(sp)
    });
  }
  allSubscriptionTransactions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  // 3. Refunds and Reversals (Order Refunds, Subscription Refunds/Chargebacks, Failed Transfer Refunds)
  const allRefundsAndReversals = [];
  const seenRefundKeys = new Set();

  for (const s of (Array.isArray(settlements) ? settlements : [])) {
    const st = String(s.status || '').toLowerCase();
    const orderLedger = orderLedgersMap[String(s.orderId || '')] || null;
    const ls = String(orderLedger?.settlementStatus || '').toLowerCase();
    const es = String(orderLedger?.escrowStatus || '').toLowerCase();

    if (st === 'refunded' || st === 'refund_requested' || ls === 'refunded' || es === 'refunded') {
      const key = `order:${s.orderId || s.reference}`;
      if (seenRefundKeys.has(key)) continue;
      seenRefundKeys.add(key);

      const ord = ordersMap instanceof Map ? ordersMap.get(String(s.orderId || '')) : null;
      const pay = paymentByRef.get(String(s.paymentReference || '')) || paymentByOrderId.get(String(s.orderId || ''));
      allRefundsAndReversals.push({
        reference: s.paymentReference || s.reference || key,
        relatedOrderId: s.orderId || null,
        partyName: pay?.clientName || ord?.client_name || clientNameById.get(String(s.clientId || '')) || 'Customer',
        artistName: pay?.artistName || ord?.artist_name || artistNameById.get(String(s.artistId || '')) || 'Artist',
        transactionType: st === 'refund_requested' ? 'Order Refund (Pending)' : 'Order Refund',
        category: 'order_refund',
        amountNgn: Math.max(0, Math.round(Number(s.grossAmountNgn || pay?.amountNgn || 0))),
        commissionImpactNgn: 0,
        status: st === 'refund_requested' ? 'Refund Requested' : 'Refunded',
        date: s.refundedAt || orderLedger?.refundedAt || s.updatedAt || s.createdAt || null
      });
    }
  }

  for (const sp of (Array.isArray(subscriptionPayments) ? subscriptionPayments : [])) {
    if (!isRefundedOrReversedSubscriptionPayment(sp)) continue;
    const key = `sub:${sp.reference || sp.id}`;
    if (seenRefundKeys.has(key)) continue;
    seenRefundKeys.add(key);
    const st = String(sp.status || '').toLowerCase();
    allRefundsAndReversals.push({
      reference: sp.reference || sp.id,
      relatedOrderId: null,
      partyName: sp.artistName || artistNameById.get(String(sp.artistId || '')) || 'Artist',
      artistName: sp.artistName || artistNameById.get(String(sp.artistId || '')) || 'Artist',
      transactionType: st === 'chargeback' ? 'Subscription Chargeback' : st === 'reversed' ? 'Subscription Reversal' : 'Subscription Refund',
      category: 'subscription_refund',
      amountNgn: Math.max(0, Math.round(Number(sp.amountNgn || 0))),
      commissionImpactNgn: 0,
      status: st === 'chargeback' ? 'Chargeback' : st === 'reversed' ? 'Reversed' : 'Refunded',
      date: sp.refundedAt || sp.reversedAt || sp.chargebackAt || sp.updatedAt || sp.createdAt || null
    });
  }

  for (const w of (Array.isArray(withdrawals) ? withdrawals : [])) {
    const st = String(w.status || '').toLowerCase();
    if (st === 'failed' || st === 'rejected' || st === 'reversed') {
      const key = `wd:${w.reference || w.id}`;
      if (seenRefundKeys.has(key)) continue;
      seenRefundKeys.add(key);
      allRefundsAndReversals.push({
        reference: w.reference || w.id,
        relatedOrderId: null,
        partyName: w.artistName || artistNameById.get(String(w.artistId || '')) || 'Artist',
        artistName: w.artistName || artistNameById.get(String(w.artistId || '')) || 'Artist',
        transactionType: 'Withdrawal Reversal (Returned to Artist Wallet)',
        category: 'withdrawal_reversal',
        amountNgn: Math.max(0, Math.round(Number(w.amountNgn || 0))),
        commissionImpactNgn: 0,
        status: w.status || 'Reversed',
        date: w.updatedAt || w.createdAt || null
      });
    }
  }
  allRefundsAndReversals.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  // Apply selected date range filter consistently across all revenue metrics, charts, and transaction lists
  const commissionTransactions = allCommissionTransactions.filter(tx => isWithinRange(tx.date, dateFilter));
  const subscriptionTransactions = allSubscriptionTransactions.filter(tx => isWithinRange(tx.date, dateFilter));
  const settledSubscriptionTransactions = subscriptionTransactions.filter(tx => tx.countsAsRevenue);
  const refundsAndReversals = allRefundsAndReversals.filter(tx => isWithinRange(tx.date, dateFilter));

  const commissionRevenueNgn = commissionTransactions.reduce((sum, tx) => sum + Number(tx.commissionAmountNgn || 0), 0);
  const subscriptionRevenueNgn = settledSubscriptionTransactions.reduce((sum, tx) => sum + Number(tx.amountNgn || 0), 0);
  const totalRevenueNgn = commissionRevenueNgn + subscriptionRevenueNgn;

  const customerPaymentsFiltered = (Array.isArray(payments) ? payments : []).filter(p =>
    isWithinRange(p.confirmedAt || p.createdAt, dateFilter)
  );
  const withdrawalsFiltered = (Array.isArray(withdrawals) ? withdrawals : []).filter(w =>
    isWithinRange(w.completedAt || w.updatedAt || w.createdAt, dateFilter)
  );

  // Build Revenue Analytics Time Series (Commission, Subscription, Total)
  const bucketMap = new Map();
  for (const preset of enumerateRangeBuckets(dateFilter)) {
    bucketMap.set(preset.key, {
      key: preset.key,
      label: preset.label,
      commissionRevenueNgn: 0,
      subscriptionRevenueNgn: 0,
      totalRevenueNgn: 0,
      commissionCount: 0,
      subscriptionCount: 0
    });
  }

  for (const tx of commissionTransactions) {
    const { key, label } = formatBucketKeyAndLabel(tx.date, dateFilter.granularity);
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        key,
        label,
        commissionRevenueNgn: 0,
        subscriptionRevenueNgn: 0,
        totalRevenueNgn: 0,
        commissionCount: 0,
        subscriptionCount: 0
      });
    }
    const b = bucketMap.get(key);
    b.commissionRevenueNgn += Number(tx.commissionAmountNgn || 0);
    b.commissionCount += 1;
    b.totalRevenueNgn = b.commissionRevenueNgn + b.subscriptionRevenueNgn;
  }

  for (const tx of settledSubscriptionTransactions) {
    const { key, label } = formatBucketKeyAndLabel(tx.date, dateFilter.granularity);
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        key,
        label,
        commissionRevenueNgn: 0,
        subscriptionRevenueNgn: 0,
        totalRevenueNgn: 0,
        commissionCount: 0,
        subscriptionCount: 0
      });
    }
    const b = bucketMap.get(key);
    b.subscriptionRevenueNgn += Number(tx.amountNgn || 0);
    b.subscriptionCount += 1;
    b.totalRevenueNgn = b.commissionRevenueNgn + b.subscriptionRevenueNgn;
  }

  const revenueSeries = Array.from(bucketMap.values()).sort((a, b) => a.key.localeCompare(b.key));

  return {
    dateFilter,
    revenueSummary: {
      commissionRevenueNgn,
      commissionTransactionCount: commissionTransactions.length,
      subscriptionRevenueNgn,
      subscriptionTransactionCount: settledSubscriptionTransactions.length,
      totalRevenueNgn,
      refundsAndReversalsCount: refundsAndReversals.length,
      refundsAndReversalsNgn: refundsAndReversals.reduce((sum, r) => sum + Number(r.amountNgn || 0), 0),
      grossCustomerVolumeNgn: customerPaymentsFiltered
        .filter(p => String(p.status || '').toLowerCase() === 'confirmed')
        .reduce((sum, p) => sum + Number(p.amountNgn || 0), 0),
      artistWithdrawalsSettledNgn: withdrawalsFiltered
        .filter(w => String(w.status || '').toLowerCase() === 'successful')
        .reduce((sum, w) => sum + Number(w.amountNgn || 0), 0)
    },
    revenueSeries,
    commissionTransactions,
    subscriptionTransactions,
    refundsAndReversals,
    paymentsFiltered: customerPaymentsFiltered,
    withdrawalsFiltered
  };
}

function escapeCsvCell(val) {
  let str = String(val === null || val === undefined ? '' : val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildFinancialCsvReport({ section = 'overview', breakdown = {}, summary = {} } = {}) {
  const rows = [];
  const rev = breakdown.revenueSummary || {};
  const filterLabel = breakdown.dateFilter?.label || 'All Time';

  if (section === 'overview' || section === 'all') {
    rows.push(['Artreva Financial Revenue Summary', `Period: ${filterLabel}`]);
    rows.push(['Metric', 'Amount (NGN)', 'Transaction Count']);
    rows.push(['Commission Revenue (Artreva)', rev.commissionRevenueNgn || 0, rev.commissionTransactionCount || 0]);
    rows.push(['Subscription Revenue (Reva Pro)', rev.subscriptionRevenueNgn || 0, rev.subscriptionTransactionCount || 0]);
    rows.push(['Total Artreva Revenue (Commission + Subscription)', rev.totalRevenueNgn || 0, (rev.commissionTransactionCount || 0) + (rev.subscriptionTransactionCount || 0)]);
    rows.push(['Gross Customer Artwork Payments (Includes Artist Payouts)', rev.grossCustomerVolumeNgn || 0, '']);
    rows.push(['Pending Artist Earnings (Held / Not Artreva Revenue)', summary.totalPendingArtistEarningsNgn || 0, '']);
    rows.push(['Available Artist Balances (Owed to Artists)', summary.totalAvailableArtistBalancesNgn || 0, '']);
    rows.push(['Refunds & Reversals Total', rev.refundsAndReversalsNgn || 0, rev.refundsAndReversalsCount || 0]);
    rows.push([]);
  }

  if (section === 'overview' || section === 'commissions' || section === 'all') {
    rows.push(['COMMISSION TRANSACTIONS']);
    rows.push(['Reference', 'Order ID', 'Artist', 'Customer', 'Plan Tier', 'Gross Order (NGN)', 'Rate (%)', 'Commission Revenue (NGN)', 'Artist Net (NGN)', 'Status', 'Date']);
    for (const c of (breakdown.commissionTransactions || [])) {
      rows.push([
        c.reference,
        c.orderId || '',
        c.artistName,
        c.clientName,
        c.planLabel,
        c.grossAmountNgn,
        c.commissionRatePercent,
        c.commissionAmountNgn,
        c.artistNetAmountNgn,
        c.status,
        c.date || ''
      ]);
    }
    rows.push([]);
  }

  if (section === 'overview' || section === 'subscriptions' || section === 'all') {
    rows.push(['SUBSCRIPTION TRANSACTIONS']);
    rows.push(['Reference', 'Artist', 'Email', 'Plan', 'Amount (NGN)', 'Status', 'Confirmed Via', 'Period Start', 'Period End', 'Date']);
    for (const s of (breakdown.subscriptionTransactions || [])) {
      rows.push([
        s.reference,
        s.artistName,
        s.artistEmail || '',
        s.planName,
        s.amountNgn,
        s.status,
        s.confirmedVia || '',
        s.periodStart || '',
        s.periodEnd || '',
        s.date || ''
      ]);
    }
    rows.push([]);
  }

  if (section === 'withdrawals' || section === 'all') {
    rows.push(['ARTIST PAYOUTS & WITHDRAWALS']);
    rows.push(['Reference', 'Artist', 'Bank', 'Account', 'Amount (NGN)', 'Status', 'Date']);
    for (const w of (breakdown.withdrawalsFiltered || [])) {
      rows.push([
        w.reference || w.id || '',
        w.artistName || w.artistId || '',
        w.bankName || '',
        w.accountNumberMasked || w.accountName || '',
        w.amountNgn || 0,
        w.status || '',
        w.completedAt || w.createdAt || ''
      ]);
    }
    rows.push([]);
  }

  if (section === 'payments' || section === 'all') {
    rows.push(['CUSTOMER ARTWORK PAYMENTS']);
    rows.push(['Reference', 'Customer', 'Artist', 'Order ID', 'Amount (NGN)', 'Provider', 'Status', 'Date']);
    for (const p of (breakdown.paymentsFiltered || [])) {
      rows.push([
        p.reference || '',
        p.clientName || p.clientId || '',
        p.artistName || p.artistId || '',
        p.orderId || '',
        p.amountNgn || 0,
        p.providerName || 'Paystack',
        p.status || '',
        p.confirmedAt || p.createdAt || ''
      ]);
    }
    rows.push([]);
  }

  if (section === 'refunds' || section === 'all') {
    rows.push(['REFUNDS & REVERSALS']);
    rows.push(['Reference', 'Type', 'Party', 'Artist', 'Amount (NGN)', 'Status', 'Date']);
    for (const r of (breakdown.refundsAndReversals || [])) {
      rows.push([
        r.reference || '',
        r.transactionType || '',
        r.partyName || '',
        r.artistName || '',
        r.amountNgn || 0,
        r.status || '',
        r.date || ''
      ]);
    }
  }

  return rows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
}

module.exports = {
  resolveDateRange,
  isWithinRange,
  isCompletedCommissionSettlement,
  isSettledSubscriptionPayment,
  isRefundedOrReversedSubscriptionPayment,
  computeFinancialBreakdown,
  buildFinancialCsvReport
};
