const crypto = require('crypto');
const path = require('path');
const { supabaseAdmin } = require('../config/supabase');
const paystackService = require('../services/paystackService');
const ledgerStore = require('../utils/ledgerStore');
const { saveUploadFile } = require('../utils/uploadHelper');
const {
  isThirdPartyPayoutRestriction,
  shouldQueueManualPayoutFallback,
  validateAnyPayoutAccountInput
} = require('../utils/payoutHelpers');

const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { _helpers: msgHelpers } = require('./messageController');
const { computeFinancialBreakdown, buildFinancialCsvReport } = require('../utils/revenueCalculator');

const COMMISSIONS_KEY = 'commissions/all.json';

function parsePositiveNgn(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

function getRequestOrigin(req) {
  const configured = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const originHeader = String(req.headers.origin || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/.+/i.test(originHeader)) return originHeader;
  const host = req.get('host');
  return host ? `${req.protocol || 'http'}://${host}` : '';
}

async function getOrderAndParticipants(orderId) {
  const cleanId = String(orderId || '').trim();
  if (!cleanId) return null;

  const store = await readJson(COMMISSIONS_KEY, { items: [] });
  const storedOrder = (Array.isArray(store?.items) ? store.items : []).find(c => String(c.id) === cleanId);
  if (storedOrder) {
    if (!storedOrder.artist_user_id && storedOrder.artist_id) {
      const { data: artist } = await supabaseAdmin
        .from('artists')
        .select('user_id, account_name')
        .eq('id', storedOrder.artist_id)
        .single();
      if (artist) {
        return {
          ...storedOrder,
          artist_user_id: artist.user_id,
          artist_name: storedOrder.artist_name || artist.account_name || 'Artist'
        };
      }
    }
    return storedOrder;
  }

  const { data: commission, error } = await supabaseAdmin
    .from('commissions')
    .select('*')
    .eq('id', cleanId)
    .single();

  if (error || !commission) return null;

  if (!commission.artist_user_id && commission.artist_id) {
    const { data: artist } = await supabaseAdmin
      .from('artists')
      .select('user_id, account_name')
      .eq('id', commission.artist_id)
      .single();
    if (artist) {
      commission.artist_user_id = artist.user_id;
      if (!commission.artist_name) commission.artist_name = artist.account_name || 'Artist';
    }
  }
  return commission;
}

async function syncCommissionRecord(orderId, appStorePatch = {}, dbPatch = {}) {
  const cleanId = String(orderId || '').trim();
  if (!cleanId) return;

  try {
    const store = await readJson(COMMISSIONS_KEY, { items: [] });
    const items = Array.isArray(store?.items) ? [...store.items] : [];
    const idx = items.findIndex(c => String(c.id) === cleanId);
    if (idx !== -1) {
      items[idx] = {
        ...items[idx],
        ...appStorePatch,
        updated_at: new Date().toISOString()
      };
      await writeJson(COMMISSIONS_KEY, { items });
    }
  } catch (_err) {}

  try {
    if (Object.keys(dbPatch).length > 0) {
      await supabaseAdmin
        .from('commissions')
        .update(dbPatch)
        .eq('id', cleanId);
    }
  } catch (_err) {}
}

async function pushOrderNotification(userId, entry) {
  if (!userId) return;
  try {
    const notifKey = `notifications/${sanitizeKey(userId)}.json`;
    const cur = await readJson(notifKey, { items: [] });
    const items = Array.isArray(cur?.items) ? [...cur.items] : [];
    items.unshift(entry);
    await writeJson(notifKey, { ...(cur || {}), items: items.slice(0, 120) });
  } catch (_err) {}
}

async function getArtistForUser(userId) {
  const { data: artist } = await supabaseAdmin
    .from('artists')
    .select('*')
    .eq('user_id', userId)
    .single();
  return artist || null;
}

async function resolveClientEmail(req, commission) {
  const direct = String(req.user?.email || commission?.client_email || '').trim();
  if (direct && direct.includes('@')) return direct;
  try {
    const { data: profile } = await supabaseAdmin
      .from('user_profiles')
      .select('email')
      .eq('id', req.user.id)
      .single();
    if (profile?.email) return String(profile.email).trim();
  } catch (_err) {}
  return '';
}

/**
 * Shared idempotent confirmation handler called by both Paystack webhook
 * (charge.success) and authenticated redirect verification (/payments/verify/:reference).
 */
async function confirmPaystackPayment(paymentRef, paystackTxData, source = 'paystack_webhook') {
  return ledgerStore.withKeyLock(`pay_confirm_${paymentRef}`, async () => {
    let targetPayment = null;
    let alreadyConfirmed = false;

    const txStatus = String(paystackTxData?.status || '').toLowerCase();
    if (txStatus !== 'success') {
      return {
        ok: false,
        code: 'PAYMENT_NOT_SUCCESSFUL',
        message: `Paystack transaction status is "${txStatus || 'unknown'}", not success.`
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

    await ledgerStore.mutatePayments(async (payments) => {
      const idx = payments.findIndex(p => p.reference === paymentRef);
      if (idx === -1) return;
      const p = payments[idx];
      if (p.status === 'confirmed') {
        alreadyConfirmed = true;
        targetPayment = p;
        return;
      }

      // Check if another payment reference for the same order already confirmed
      const otherConfirmed = payments.find(
        other => other.orderId === p.orderId && other.status === 'confirmed'
      );
      if (otherConfirmed) {
        alreadyConfirmed = true;
        targetPayment = otherConfirmed;
        return;
      }

      // Paystack returns amounts in kobo (NGN * 100)
      const expectedKobo = Math.round(Number(p.amountNgn) * 100);
      const paidKobo = Math.round(Number(paystackTxData?.amount || 0));
      if (!Number.isFinite(paidKobo) || paidKobo !== expectedKobo) {
        throw new Error('AMOUNT_MISMATCH');
      }

      payments[idx] = {
        ...p,
        status: 'confirmed',
        paymentStage: 'Customer payment received',
        providerName: 'Paystack',
        paystackTransactionId: paystackTxData?.id || null,
        paystackChannel: paystackTxData?.channel || null,
        confirmedVia: source,
        confirmedAt: paystackTxData?.paid_at || new Date().toISOString()
      };
      targetPayment = payments[idx];
    });

    if (!targetPayment) {
      return { ok: false, code: 'PAYMENT_NOT_FOUND', message: 'Payment record not found' };
    }
    if (alreadyConfirmed) {
      return { ok: true, duplicate: true, payment: targetPayment };
    }

    await ledgerStore.mutateEscrows(async (settlements) => {
      const idx = settlements.findIndex(
        e => e.paymentReference === targetPayment.reference || e.orderId === targetPayment.orderId
      );
      if (idx !== -1) {
        settlements[idx] = {
          ...settlements[idx],
          paymentReference: targetPayment.reference,
          status: 'pending_earnings',
          heldAt: new Date().toISOString()
        };
      }
    });

    await ledgerStore.upsertOrderLedger(targetPayment.orderId, (prev) => ({
      ...prev,
      paymentReference: targetPayment.reference,
      paymentStatus: 'confirmed',
      settlementStatus: 'pending_earnings',
      escrowStatus: 'held',
      orderStage: 'Payment Confirmed - Pending Artist Earnings',
      paymentConfirmedAt: targetPayment.confirmedAt
    }));

    await syncCommissionRecord(
      targetPayment.orderId,
      { status: 'in-progress', payment_status: 'paid' },
      { status: 'in-progress', payment_status: 'paid' }
    );

    // Credit Artist Wallet Pending Earnings (not withdrawable until delivery + customer confirmation)
    await ledgerStore.mutateArtistWallet(
      targetPayment.artistId,
      (wallet) => {
        const alreadyCredited = wallet.transactions.some(
          t => (t.reference === targetPayment.reference || t.orderId === targetPayment.orderId) &&
               (t.type === 'order_pending_earning' || t.type === 'escrow_pending_credit')
        );
        if (alreadyCredited) return wallet;

        wallet.pendingEarnings += targetPayment.amountNgn;
        wallet.transactions.unshift({
          id: crypto.randomUUID(),
          reference: targetPayment.reference,
          orderId: targetPayment.orderId,
          type: 'order_pending_earning',
          label: `Pending Earnings — Paystack Payment (${targetPayment.clientName || 'Customer'})`,
          grossAmountNgn: targetPayment.amountNgn,
          commissionAmountNgn: 0,
          netAmountNgn: targetPayment.amountNgn,
          status: 'Pending',
          createdAt: new Date().toISOString()
        });
        return wallet;
      },
      { artistUserId: targetPayment.artistUserId, artistName: targetPayment.artistName }
    );

    await ledgerStore.appendAuditLog({
      action: 'paystack_payment_confirmed',
      actorId: source,
      actorRole: 'provider',
      orderId: targetPayment.orderId,
      artistId: targetPayment.artistId,
      clientId: targetPayment.clientId,
      reference: targetPayment.reference,
      amountNgn: targetPayment.amountNgn,
      details: {
        paystackTransactionId: targetPayment.paystackTransactionId,
        channel: targetPayment.paystackChannel,
        stage: 'Pending artist earnings'
      }
    });

    await pushOrderNotification(targetPayment.artistUserId, {
      id: `pay_conf_art_${targetPayment.reference}`,
      type: 'payment_confirmed',
      title: `Payment Received: ₦${Number(targetPayment.amountNgn || 0).toLocaleString()}`,
      body: `${targetPayment.clientName || 'Customer'} completed payment via Paystack. ₦${Number(targetPayment.amountNgn || 0).toLocaleString()} is in your Pending Earnings while you complete and deliver the artwork.`,
      commissionId: targetPayment.orderId,
      created_at: new Date().toISOString()
    });

    return { ok: true, duplicate: false, payment: targetPayment };
  });
}

function sanitizeWithdrawalForArtist(w) {
  if (!w) return w;
  if (!w.bankAccount) return w;
  const { accountNumber: _omit, ...safeBank } = w.bankAccount;
  return {
    ...w,
    bankAccount: safeBank
  };
}

/**
 * Shared idempotent transfer settlement helper called by Paystack transfer webhooks,
 * Paystack /transfer/verify/:reference syncs, and Admin manual payout settlements.
 */
async function settlePaystackTransfer(reference, nextStatus, eventData = {}, actorId = 'paystack_webhook') {
  return ledgerStore.withKeyLock(`transfer_settle_${reference}`, async () => {
    let updatedWithdrawal = null;
    let transitionNeeded = false;

    await ledgerStore.mutateWithdrawals(async (withdrawals) => {
      const idx = withdrawals.findIndex(w => w.reference === reference);
      if (idx === -1) return;
      const w = withdrawals[idx];
      if (w.status === 'Successful' || w.status === 'Failed') {
        updatedWithdrawal = w;
        return;
      }
      if (w.status !== nextStatus) {
        transitionNeeded = true;
      }
      withdrawals[idx] = {
        ...w,
        status: nextStatus,
        transferCode: eventData.transfer_code || w.transferCode || null,
        paystackTransferId: eventData.id || w.paystackTransferId || null,
        payoutReference: eventData.payoutReference || w.payoutReference || null,
        settledBy: actorId,
        failureReason: nextStatus === 'Failed'
          ? String(eventData.reason || eventData.complete_message || eventData.failure_reason || w.failureReason || 'Transfer failed on Paystack')
          : '',
        completedAt: (nextStatus === 'Successful' || nextStatus === 'Failed') ? new Date().toISOString() : null,
        updatedAt: new Date().toISOString()
      };
      updatedWithdrawal = withdrawals[idx];
    });

    if (!updatedWithdrawal) {
      return { ok: false, code: 'WITHDRAWAL_NOT_FOUND', message: 'Withdrawal record not found' };
    }

    if (transitionNeeded && (nextStatus === 'Successful' || nextStatus === 'Failed')) {
      const isAdminSettlement = actorId.startsWith('admin:');
      await ledgerStore.mutateArtistWallet(updatedWithdrawal.artistId, (wallet) => {
        const alreadySettled = wallet.transactions.some(
          t => t.reference === updatedWithdrawal.reference &&
               (t.type === 'withdrawal_completed' || t.type === 'withdrawal_failed_refund')
        );
        if (alreadySettled) return wallet;

        wallet.pendingWithdrawalBalance = Math.max(0, (wallet.pendingWithdrawalBalance || 0) - updatedWithdrawal.amountNgn);
        if (nextStatus === 'Successful') {
          wallet.totalWithdrawn += updatedWithdrawal.amountNgn;
          wallet.transactions.unshift({
            id: crypto.randomUUID(),
            reference: updatedWithdrawal.reference,
            type: 'withdrawal_completed',
            label: `Withdrawal Completed (${updatedWithdrawal.bankAccount?.bankName || 'Bank'})`,
            grossAmountNgn: updatedWithdrawal.amountNgn,
            commissionAmountNgn: 0,
            netAmountNgn: updatedWithdrawal.amountNgn,
            status: 'Successful',
            createdAt: new Date().toISOString()
          });
        } else {
          wallet.availableBalance += updatedWithdrawal.amountNgn;
          wallet.transactions.unshift({
            id: crypto.randomUUID(),
            reference: updatedWithdrawal.reference,
            type: 'withdrawal_failed_refund',
            label: isAdminSettlement
              ? 'Withdrawal Returned — Funds Restored to Available Balance'
              : 'Withdrawal Failed — Funds Returned to Available Balance',
            grossAmountNgn: updatedWithdrawal.amountNgn,
            commissionAmountNgn: 0,
            netAmountNgn: updatedWithdrawal.amountNgn,
            status: 'Failed',
            createdAt: new Date().toISOString()
          });
        }
        return wallet;
      });

      await ledgerStore.appendAuditLog({
        action: nextStatus === 'Successful' ? 'withdrawal_completed' : 'withdrawal_failed',
        actorId,
        actorRole: isAdminSettlement ? 'admin' : 'provider',
        artistId: updatedWithdrawal.artistId,
        reference: updatedWithdrawal.reference,
        amountNgn: updatedWithdrawal.amountNgn,
        details: {
          transferCode: updatedWithdrawal.transferCode || null,
          payoutReference: updatedWithdrawal.payoutReference || null,
          payoutChannel: updatedWithdrawal.payoutChannel || 'paystack_transfer',
          failureReason: updatedWithdrawal.failureReason || ''
        }
      });
    }

    return { ok: true, withdrawal: updatedWithdrawal, transitioned: transitionNeeded };
  });
}

// ==================== QUOTATIONS (ARTIST -> CLIENT) ====================

// @desc    Artist sends or updates an exact price quotation for a commission request
// @route   POST /api/commissions/:id/quote
// @access  Private (Artist owning the order)
exports.sendQuotation = async (req, res) => {
  try {
    const orderId = req.params.id;
    const { amountNgn, turnaround, scopeNotes } = req.body || {};
    const parsedAmount = parsePositiveNgn(amountNgn);

    if (!parsedAmount || parsedAmount < 1000 || parsedAmount > 100000000) {
      return res.status(400).json({
        success: false,
        message: 'Quotation amount must be between ₦1,000 and ₦100,000,000'
      });
    }

    const commission = await getOrderAndParticipants(orderId);
    if (!commission || commission.artist_user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Commission order not found'
      });
    }

    if (commission.status === 'declined') {
      return res.status(400).json({
        success: false,
        message: 'Cannot quote a declined commission request'
      });
    }

    if (commission.status === 'pending') {
      const subscriptionStore = require('../utils/subscriptionStore');
      const subCtx = await subscriptionStore.getArtistEffectiveContext(commission.artist_id, req.user.id);
      const maxActive = subCtx?.permissions?.maxActiveCommissions;
      if (Number.isFinite(maxActive) && maxActive > 0) {
        const commStore = await readJson(COMMISSIONS_KEY, { items: [] });
        const activeStatuses = new Set(['accepted', 'in-progress', 'review', 'revision']);
        const activeCount = (Array.isArray(commStore?.items) ? commStore.items : []).filter(
          c => String(c.id) !== String(orderId) &&
               (c.artist_id === commission.artist_id || c.artist_user_id === req.user.id) &&
               activeStatuses.has(c.status)
        ).length;
        if (activeCount >= maxActive) {
          return res.status(403).json({
            success: false,
            code: 'SUBSCRIPTION_COMMISSION_LIMIT',
            message: `You have reached the active commission limit (${maxActive}) for your ${subCtx?.activePlan?.name || 'Free'} plan. Upgrade to Reva Pro to accept more concurrent commissions.`
          });
        }
      }
    }

    const existingLedger = await ledgerStore.getOrderLedger(orderId);
    if (existingLedger?.paymentStatus === 'confirmed' || existingLedger?.paymentStatus === 'pending') {
      return res.status(400).json({
        success: false,
        message: 'Quotation is locked because payment has already been initiated or confirmed'
      });
    }

    const quotationRef = ledgerStore.generateReference('QTE');
    const cleanTurnaround = String(turnaround || '1-2 weeks').trim().slice(0, 120);
    const cleanScope = String(scopeNotes || '').trim().slice(0, 1000);

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      artistId: commission.artist_id,
      artistUserId: commission.artist_user_id,
      clientId: commission.client_id,
      orderStage: 'Quotation Sent',
      quotation: {
        reference: quotationRef,
        amountNgn: parsedAmount,
        turnaround: cleanTurnaround,
        scopeNotes: cleanScope,
        status: 'quoted',
        quotedByUserId: req.user.id,
        quotedAt: new Date().toISOString()
      }
    }));

    await syncCommissionRecord(
      orderId,
      {
        status: commission.status === 'pending' ? 'accepted' : commission.status,
        agreed_price: parsedAmount,
        total_amount: parsedAmount,
        part_payment_amount: 0,
        part_payment_due: false,
        balance_amount: parsedAmount,
        artist_response_message: cleanScope
      },
      {
        ...(commission.status === 'pending' ? { status: 'accepted' } : {}),
        agreed_price: parsedAmount
      }
    );

    await ledgerStore.appendAuditLog({
      action: 'quotation_sent',
      actorId: req.user.id,
      actorRole: 'artist',
      orderId,
      artistId: commission.artist_id,
      clientId: commission.client_id,
      reference: quotationRef,
      amountNgn: parsedAmount,
      details: { turnaround: cleanTurnaround }
    });

    await pushOrderNotification(commission.client_id, {
      id: `quote_${orderId}_${Date.now()}`,
      type: 'commission_quote',
      title: `Official Quotation Received: ₦${parsedAmount.toLocaleString()}`,
      body: `${commission.artist_name} sent a quotation of ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}). Open Orders to accept and pay via Paystack Checkout.`,
      commissionId: orderId,
      amountNgn: parsedAmount,
      created_at: new Date().toISOString()
    });

    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: commission.client_id,
      content: `Official Quotation Sent: ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}).${cleanScope ? ` Scope: ${cleanScope}` : ''} Open your Orders page to accept this quotation and pay the full agreed price via Paystack Checkout.`,
      meta: {
        type: 'commission_quote',
        commissionId: orderId,
        quotationRef,
        amountNgn: parsedAmount
      }
    }).catch(() => {});

    await supabaseAdmin.from('messages').insert({
      recipient_id: commission.client_id,
      recipient_name: commission.client_name,
      sender_id: req.user.id,
      sender_name: commission.artist_name,
      type: 'commission_quote',
      title: `Quotation Sent: ₦${parsedAmount.toLocaleString()}`,
      body: `${commission.artist_name} sent an official quotation of ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}). Open Orders to accept and complete Paystack payment.`,
      metadata: {
        commissionId: orderId,
        quotationRef,
        amountNgn: parsedAmount
      },
      is_read: false
    });

    res.status(200).json({
      success: true,
      message: 'Quotation sent to customer',
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Send quotation error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to send quotation'
    });
  }
};

// @desc    Customer accepts the artist's quotation before making full upfront Paystack payment
// @route   POST /api/commissions/:id/accept-quote
// @access  Private (Client owning the order)
exports.acceptQuotation = async (req, res) => {
  try {
    const orderId = req.params.id;
    const commission = await getOrderAndParticipants(orderId);
    if (!commission || commission.client_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    const existing = await ledgerStore.getOrderLedger(orderId);
    if (!existing?.quotation || !existing.quotation.amountNgn) {
      return res.status(400).json({
        success: false,
        message: 'Artist has not sent a quotation for this order yet'
      });
    }

    if (existing.paymentStatus === 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'This quotation is already accepted and paid'
      });
    }

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      agreedPriceNgn: prev.quotation.amountNgn,
      orderStage: 'Quotation Accepted - Ready for Paystack Payment',
      quotation: {
        ...prev.quotation,
        status: 'accepted',
        acceptedByUserId: req.user.id,
        acceptedAt: new Date().toISOString()
      }
    }));

    await ledgerStore.appendAuditLog({
      action: 'quotation_accepted',
      actorId: req.user.id,
      actorRole: 'client',
      orderId,
      artistId: commission.artist_id,
      clientId: commission.client_id,
      reference: existing.quotation.reference,
      amountNgn: existing.quotation.amountNgn
    });

    res.status(200).json({
      success: true,
      message: 'Quotation accepted. Proceed to pay the full agreed price through Paystack Checkout.',
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Accept quotation error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to accept quotation'
    });
  }
};

// ==================== CUSTOMER PAYSTACK CHECKOUT & VERIFICATION ====================

// @desc    Initialize full agreed price Paystack Checkout after customer accepts quotation
// @route   POST /api/payments/checkout
// @access  Private (Client owning the order)
exports.initializePaystackCheckout = async (req, res) => {
  try {
    const { orderId, amountNgn } = req.body || {};
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: 'Order ID is required'
      });
    }

    const commission = await getOrderAndParticipants(orderId);
    if (!commission || commission.client_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger?.quotation || orderLedger.quotation.status !== 'accepted' || !orderLedger.agreedPriceNgn) {
      return res.status(400).json({
        success: false,
        message: 'You must accept the artist quotation before paying'
      });
    }

    const agreedAmount = Number(orderLedger.agreedPriceNgn);
    if (amountNgn !== undefined && amountNgn !== null && Number(amountNgn) !== agreedAmount) {
      return res.status(400).json({
        success: false,
        message: `Partial or altered payments are not allowed. Full agreed payment required: ₦${agreedAmount.toLocaleString()}.`
      });
    }

    if (orderLedger.paymentStatus === 'confirmed') {
      return res.status(409).json({
        success: false,
        message: 'Duplicate payment blocked: this order is already confirmed as paid.'
      });
    }

    const existingPayments = await ledgerStore.getAllPayments();
    const alreadyPaid = existingPayments.find(p => p.orderId === String(orderId) && p.status === 'confirmed');
    if (alreadyPaid) {
      return res.status(409).json({
        success: false,
        message: 'Payment already confirmed for this order'
      });
    }

    const clientEmail = await resolveClientEmail(req, commission);
    if (!clientEmail) {
      return res.status(400).json({
        success: false,
        message: 'A valid customer email address is required for Paystack Checkout'
      });
    }

    const subscriptionStore = require('../utils/subscriptionStore');
    const artistCommissionRatePercent = await subscriptionStore.getArtistEffectiveCommissionRate(
      commission.artist_id,
      commission.artist_user_id
    );
    const paymentRef = ledgerStore.generateReference('PAY');
    const settlementRef = ledgerStore.generateReference('STL');
    const origin = getRequestOrigin(req);
    const callbackUrl = origin ? `${origin}/orders.html?paymentRef=${encodeURIComponent(paymentRef)}` : undefined;

    const paystackRes = await paystackService.initializeTransaction({
      email: clientEmail,
      amountNgn: agreedAmount,
      reference: paymentRef,
      callbackUrl,
      metadata: {
        orderId: String(orderId),
        settlementRef,
        clientId: req.user.id,
        artistId: commission.artist_id,
        quotationRef: orderLedger.quotation.reference
      }
    });

    if (!paystackRes.ok) {
      await ledgerStore.appendAuditLog({
        action: 'paystack_checkout_failed',
        actorId: req.user.id,
        actorRole: 'client',
        orderId: String(orderId),
        artistId: commission.artist_id,
        clientId: req.user.id,
        reference: paymentRef,
        amountNgn: agreedAmount,
        details: {
          code: paystackRes.code,
          message: paystackRes.message
        }
      });

      return res.status(paystackRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(paystackRes.configured),
        code: paystackRes.code || 'PAYSTACK_CHECKOUT_ERROR',
        message: paystackRes.message,
        providerStatus: paystackService.getProviderStatus(),
        checkoutSummary: {
          orderId: String(orderId),
          agreedAmountNgn: agreedAmount,
          partialPaymentAllowed: false,
          commissionPercentOnCompletion: artistCommissionRatePercent
        }
      });
    }

    const checkoutUrl = paystackRes.data.authorizationUrl;

    await ledgerStore.mutatePayments(async (payments) => {
      payments.unshift({
        id: crypto.randomUUID(),
        reference: paymentRef,
        escrowReference: settlementRef,
        orderId: String(orderId),
        clientId: req.user.id,
        clientName: commission.client_name,
        artistId: commission.artist_id,
        artistUserId: commission.artist_user_id,
        artistName: commission.artist_name,
        amountNgn: agreedAmount,
        currency: 'NGN',
        paymentType: 'full_upfront',
        paymentStage: 'Checkout initiated',
        providerName: 'Paystack',
        providerCheckoutUrl: checkoutUrl,
        paystackAccessCode: paystackRes.data.accessCode || '',
        status: 'awaiting_paystack_confirmation',
        createdAt: new Date().toISOString()
      });
    });

    await ledgerStore.mutateEscrows(async (settlements) => {
      const idx = settlements.findIndex(e => e.orderId === String(orderId) && e.status === 'awaiting_payment');
      const record = {
        id: idx !== -1 ? settlements[idx].id : crypto.randomUUID(),
        reference: settlementRef,
        paymentReference: paymentRef,
        orderId: String(orderId),
        clientId: req.user.id,
        artistId: commission.artist_id,
        artistUserId: commission.artist_user_id,
        grossAmountNgn: agreedAmount,
        lockedCommissionRatePercent: artistCommissionRatePercent,
        commissionRatePercent: null,
        commissionAmountNgn: 0,
        artistNetAmountNgn: 0,
        status: 'awaiting_payment',
        createdAt: new Date().toISOString()
      };
      if (idx !== -1) settlements[idx] = record;
      else settlements.unshift(record);
    });

    await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      paymentReference: paymentRef,
      escrowReference: settlementRef,
      paymentStatus: 'pending',
      orderStage: 'Paystack Checkout Initiated - Awaiting Confirmation'
    }));

    await ledgerStore.appendAuditLog({
      action: 'paystack_checkout_initialized',
      actorId: req.user.id,
      actorRole: 'client',
      orderId: String(orderId),
      artistId: commission.artist_id,
      clientId: req.user.id,
      reference: paymentRef,
      amountNgn: agreedAmount
    });

    res.status(200).json({
      success: true,
      message: 'Paystack Checkout initialized. Redirecting to Paystack...',
      paymentReference: paymentRef,
      amountNgn: agreedAmount,
      checkoutUrl,
      providerData: paystackRes.data
    });
  } catch (error) {
    console.error('Initialize Paystack checkout error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to initialize Paystack checkout'
    });
  }
};

// @desc    Verify a Paystack transaction after redirect callback (strictly server-verified & idempotent)
// @route   GET /api/payments/verify/:reference
// @access  Private (Customer owning the payment)
exports.verifyClientPayment = async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      return res.status(400).json({ success: false, message: 'Payment reference is required' });
    }

    const payments = await ledgerStore.getAllPayments();
    const payment = payments.find(p => p.reference === reference);
    if (!payment || payment.clientId !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Payment record not found' });
    }

    if (payment.status === 'confirmed') {
      return res.status(200).json({
        success: true,
        alreadyConfirmed: true,
        message: 'Payment already confirmed via Paystack.',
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
        pending: String(txData.status || '').toLowerCase() === 'ongoing' || String(txData.status || '').toLowerCase() === 'pending',
        paystackStatus: txData.status || 'unknown',
        message: `Paystack reports payment status as "${txData.status || 'not completed'}".`
      });
    }

    const confirmed = await confirmPaystackPayment(reference, txData, 'client_verify');
    if (!confirmed.ok) {
      return res.status(400).json({
        success: false,
        message: confirmed.message
      });
    }

    return res.status(200).json({
      success: true,
      duplicate: Boolean(confirmed.duplicate),
      message: 'Paystack payment confirmed! Funds are credited to the artist\'s Pending Earnings until delivery confirmation.',
      payment: confirmed.payment
    });
  } catch (error) {
    if (error.message === 'AMOUNT_MISMATCH') {
      return res.status(400).json({ success: false, message: 'Verified Paystack amount does not match agreed order total.' });
    }
    console.error('Verify client payment error:', error);
    res.status(500).json({ success: false, message: 'Unable to verify payment with Paystack' });
  }
};

// ==================== VERIFIED PAYSTACK WEBHOOK ====================

// @desc    Handle verified server-to-server webhook events from Paystack
// @route   POST /api/payments/webhook
// @access  Public (Protected strictly by HMAC-SHA512 x-paystack-signature verification)
exports.handlePaystackWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-paystack-signature'] || '';
    const sigCheck = paystackService.verifyWebhookSignature(req.rawBody, signature);

    if (!sigCheck.valid) {
      await ledgerStore.appendAuditLog({
        action: 'paystack_webhook_signature_rejected',
        actorId: 'webhook',
        actorRole: 'provider',
        details: { reason: sigCheck.reason }
      });
      return res.status(401).json({
        success: false,
        message: sigCheck.reason || 'Invalid Paystack webhook signature'
      });
    }

    const payload = req.body || {};
    const eventType = String(payload.event || '').trim().toLowerCase();
    const eventData = payload.data && typeof payload.data === 'object' ? payload.data : {};
    const reference = String(eventData.reference || '').trim();

    if (!eventType) {
      return res.status(400).json({ success: false, message: 'Missing Paystack webhook event type' });
    }

    // 1. CUSTOMER OR ARTIST SUBSCRIPTION PAYMENT CONFIRMED VIA PAYSTACK
    if (eventType === 'charge.success') {
      if (!reference) {
        return res.status(400).json({ success: false, message: 'Missing transaction reference' });
      }

      const isSubPayment =
        eventData?.metadata?.paymentPurpose === 'artist_subscription' ||
        reference.startsWith('ART-SUB-');

      if (isSubPayment) {
        const { confirmSubscriptionPaystackPayment } = require('./subscriptionController');
        const subResult = await confirmSubscriptionPaystackPayment(reference, eventData, 'paystack_webhook');
        if (!subResult.ok) {
          if (subResult.code === 'PAYMENT_NOT_FOUND') {
            return res.status(200).json({ success: true, ignored: true, message: 'Reference not found in subscription ledger' });
          }
          return res.status(400).json({ success: false, message: subResult.message });
        }
        return res.status(200).json({
          success: true,
          duplicate: Boolean(subResult.duplicate),
          message: 'Paystack subscription charge.success processed'
        });
      }

      const result = await confirmPaystackPayment(reference, eventData, 'paystack_webhook');
      if (!result.ok) {
        if (result.code === 'PAYMENT_NOT_FOUND') {
          const { confirmSubscriptionPaystackPayment } = require('./subscriptionController');
          const subFallback = await confirmSubscriptionPaystackPayment(reference, eventData, 'paystack_webhook');
          if (subFallback.ok) {
            return res.status(200).json({
              success: true,
              duplicate: Boolean(subFallback.duplicate),
              message: 'Paystack subscription charge.success processed'
            });
          }
          return res.status(200).json({ success: true, ignored: true, message: 'Reference not owned by commission or subscription ledger' });
        }
        return res.status(400).json({ success: false, message: result.message });
      }
      return res.status(200).json({
        success: true,
        duplicate: Boolean(result.duplicate),
        message: 'Paystack charge.success processed'
      });
    }

    // 2. TRANSFER / WITHDRAWAL STATUS UPDATES FROM PAYSTACK
    if (eventType === 'transfer.success' || eventType === 'transfer.failed' || eventType === 'transfer.reversed') {
      if (!reference) {
        return res.status(400).json({ success: false, message: 'Missing transfer reference' });
      }
      const nextStatus = eventType === 'transfer.success' ? 'Successful' : 'Failed';
      const settleRes = await settlePaystackTransfer(reference, nextStatus, eventData, 'paystack_webhook');
      if (!settleRes.ok) {
        return res.status(200).json({ success: true, ignored: true, message: settleRes.message });
      }
      return res.status(200).json({
        success: true,
        message: `Transfer ${reference} updated to ${nextStatus}`
      });
    }

    // 3. REFUND PROCESSED EVENT FROM PAYSTACK (Commission Orders + Subscriptions)
    if (eventType === 'refund.processed') {
      const txRef = String(eventData.transaction_reference || eventData.reference || '').trim();
      if (txRef) {
        let targetSettlement = null;
        await ledgerStore.mutateEscrows(async (list) => {
          const idx = list.findIndex(e => e.paymentReference === txRef);
          if (idx === -1) return;
          if (list[idx].status === 'refunded') {
            targetSettlement = { ...list[idx], alreadyRefunded: true };
            return;
          }
          list[idx] = { ...list[idx], status: 'refunded', refundedAt: new Date().toISOString() };
          targetSettlement = list[idx];
        });

        if (targetSettlement && !targetSettlement.alreadyRefunded) {
          await ledgerStore.upsertOrderLedger(targetSettlement.orderId, (prev) => ({
            ...prev,
            settlementStatus: 'refunded',
            escrowStatus: 'refunded',
            orderStage: 'Refunded to Customer via Paystack',
            refundedAt: targetSettlement.refundedAt
          }));

          await ledgerStore.mutateArtistWallet(targetSettlement.artistId, (wallet) => {
            const dup = wallet.transactions.some(
              t => t.reference === targetSettlement.reference && t.type === 'order_refund_reversal'
            );
            if (dup) return wallet;
            wallet.pendingEarnings = Math.max(0, wallet.pendingEarnings - targetSettlement.grossAmountNgn);
            wallet.transactions.unshift({
              id: crypto.randomUUID(),
              reference: targetSettlement.reference,
              orderId: targetSettlement.orderId,
              type: 'order_refund_reversal',
              label: 'Order Refunded to Customer via Paystack',
              grossAmountNgn: targetSettlement.grossAmountNgn,
              commissionAmountNgn: 0,
              netAmountNgn: 0,
              status: 'Refunded',
              createdAt: new Date().toISOString()
            });
            return wallet;
          });

          await ledgerStore.appendAuditLog({
            action: 'paystack_refund_confirmed',
            actorId: 'paystack_webhook',
            actorRole: 'provider',
            orderId: targetSettlement.orderId,
            artistId: targetSettlement.artistId,
            clientId: targetSettlement.clientId,
            reference: txRef,
            amountNgn: targetSettlement.grossAmountNgn
          });
        }

        // Also reconcile subscription refund if txRef belongs to an artist subscription payment
        const subscriptionStore = require('../utils/subscriptionStore');
        let refundedSubPayment = null;
        await subscriptionStore.mutateSubscriptionPayments(async (list) => {
          const idx = list.findIndex(p => p.reference === txRef);
          if (idx === -1) return;
          if (list[idx].status === 'refunded') return;
          const nowIso = new Date().toISOString();
          list[idx] = {
            ...list[idx],
            status: 'refunded',
            refundedAt: nowIso,
            updatedAt: nowIso
          };
          refundedSubPayment = list[idx];
        });

        if (refundedSubPayment) {
          await ledgerStore.appendAuditLog({
            action: 'paystack_subscription_refund_confirmed',
            actorId: 'paystack_webhook',
            actorRole: 'provider',
            artistId: refundedSubPayment.artistId,
            reference: txRef,
            amountNgn: refundedSubPayment.amountNgn,
            details: { planSlug: refundedSubPayment.planSlug }
          });
        }
      }
      return res.status(200).json({ success: true, message: 'Refund event processed' });
    }

    // 4. CHARGEBACK / DISPUTE LOST EVENT FROM PAYSTACK
    if (eventType === 'charge.dispute.resolve' || eventType === 'charge.dispute.create') {
      const txRef = String(
        eventData.transaction?.reference || eventData.transaction_reference || eventData.reference || ''
      ).trim();
      const resolution = String(eventData.resolution || eventData.status || '').toLowerCase();
      const isLost = eventType === 'charge.dispute.resolve' && resolution.includes('merchant-lost');

      if (txRef && isLost) {
        const subscriptionStore = require('../utils/subscriptionStore');
        let reversedSub = null;
        await subscriptionStore.mutateSubscriptionPayments(async (list) => {
          const idx = list.findIndex(p => p.reference === txRef);
          if (idx === -1 || list[idx].status === 'chargeback') return;
          const nowIso = new Date().toISOString();
          list[idx] = {
            ...list[idx],
            status: 'chargeback',
            chargebackAt: nowIso,
            updatedAt: nowIso
          };
          reversedSub = list[idx];
        });
        if (reversedSub) {
          await ledgerStore.appendAuditLog({
            action: 'paystack_subscription_chargeback',
            actorId: 'paystack_webhook',
            actorRole: 'provider',
            artistId: reversedSub.artistId,
            reference: txRef,
            amountNgn: reversedSub.amountNgn
          });
        }
      }
      return res.status(200).json({ success: true, message: 'Charge dispute webhook processed' });
    }

    return res.status(200).json({ success: true, ignored: true, message: `Unhandled Paystack event ${eventType}` });
  } catch (error) {
    if (error.message === 'AMOUNT_MISMATCH') {
      return res.status(400).json({ success: false, message: 'Paystack payment amount mismatch' });
    }
    console.error('Paystack webhook error:', error);
    return res.status(500).json({ success: false, message: 'Webhook processing error' });
  }
};

// ==================== DELIVERY, SATISFACTION, COMMISSION & DISPUTES ====================

// @desc    Artist marks paid order as completed and submits delivered item image confirmation
// @route   POST /api/commissions/:id/deliver
// @access  Private (Artist owning order)
exports.markOrderDelivered = async (req, res) => {
  try {
    const orderId = req.params.id;
    const { deliveryNote } = req.body || {};
    const commission = await getOrderAndParticipants(orderId);

    if (!commission || commission.artist_user_id !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Artwork delivery can only be confirmed after full customer payment is confirmed via Paystack'
      });
    }

    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({
        success: false,
        message: 'Order has an open dispute'
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please upload an image file (JPEG, PNG, GIF, or WEBP) of the delivered item'
      });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
    const fileName = `delivery_${sanitizeKey(orderId)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    const cleanProofUrl = await saveUploadFile('deliveries', fileName, req.file);
    const cleanDeliveryNote = String(deliveryNote || 'Artwork completed and delivered').trim().slice(0, 1000);

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      orderStage: 'Delivered - Awaiting Customer Confirmation',
      delivery: {
        deliveredByUserId: req.user.id,
        deliveredAt: new Date().toISOString(),
        deliveryNote: cleanDeliveryNote,
        proofUrl: cleanProofUrl,
        proofType: 'image',
        proofFileName: String(req.file.originalname || fileName).slice(0, 180)
      }
    }));

    await syncCommissionRecord(
      orderId,
      { status: 'completed' },
      { status: 'completed', completed_at: new Date().toISOString() }
    );

    await ledgerStore.appendAuditLog({
      action: 'order_marked_delivered',
      actorId: req.user.id,
      actorRole: 'artist',
      orderId,
      artistId: commission.artist_id,
      clientId: commission.client_id
    });

    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: commission.client_id,
      content: `${commission.artist_name} marked your order as Completed & Delivered and uploaded an image of the delivered item. Please inspect the work and confirm receipt & satisfaction on your Orders page.`,
      meta: {
        type: 'commission_delivery',
        commissionId: orderId,
        proofUrl: cleanProofUrl,
        deliveryNote: cleanDeliveryNote
      }
    }).catch(() => {});

    await supabaseAdmin.from('messages').insert({
      recipient_id: commission.client_id,
      recipient_name: commission.client_name,
      sender_id: req.user.id,
      sender_name: commission.artist_name,
      type: 'commission_delivery',
      title: 'Artwork Completed & Delivered',
      body: `${commission.artist_name} marked your order as completed and delivered. Please inspect the work and confirm receipt & satisfaction on your Orders page.`,
      metadata: { commissionId: orderId, proofUrl: cleanProofUrl },
      is_read: false
    });

    res.status(200).json({
      success: true,
      message: 'Delivery confirmation and delivered item image recorded. Waiting for customer receipt & satisfaction confirmation.',
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Mark delivered error:', error);
    res.status(500).json({ success: false, message: 'Error recording delivery confirmation' });
  }
};

/**
 * Shared idempotent helper to deduct Artreva commission and move artist net
 * earnings from Pending Earnings -> Available Balance (Eligible for Payout).
 */
async function releaseOrderEarningsToAvailable(orderId, actorId, actorRole) {
  return ledgerStore.withKeyLock(`settlement_${orderId}`, async () => {
    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return { ok: false, status: 400, message: 'Order payment must be confirmed via Paystack first' };
    }
    if (orderLedger.disputeStatus === 'open') {
      return { ok: false, status: 409, message: 'Cannot release earnings while an open dispute exists' };
    }
    if (
      orderLedger.settlementStatus === 'eligible_for_payout' ||
      orderLedger.escrowStatus === 'released' ||
      orderLedger.settlementStatus === 'refunded' ||
      orderLedger.escrowStatus === 'refunded'
    ) {
      return { ok: true, duplicate: true, orderLedger };
    }

    const settlements = await ledgerStore.getAllEscrows();
    const settlement = settlements.find(e => e.orderId === String(orderId));
    if (!settlement) {
      return { ok: false, status: 404, message: 'Order settlement record not found' };
    }

    const subscriptionStore = require('../utils/subscriptionStore');
    const grossAmountNgn = Number(settlement.grossAmountNgn);
    const commissionRatePercent = settlement.lockedCommissionRatePercent !== null && settlement.lockedCommissionRatePercent !== undefined
      ? Number(settlement.lockedCommissionRatePercent)
      : await subscriptionStore.getArtistEffectiveCommissionRate(settlement.artistId, settlement.artistUserId);
    const commissionAmountNgn = Math.round((grossAmountNgn * commissionRatePercent) / 100);
    const artistNetAmountNgn = Math.max(0, grossAmountNgn - commissionAmountNgn);
    const releasedAt = new Date().toISOString();

    await ledgerStore.mutateEscrows(async (list) => {
      const idx = list.findIndex(e => e.orderId === String(orderId));
      if (idx !== -1) {
        list[idx] = {
          ...list[idx],
          status: 'eligible_for_payout',
          commissionRatePercent,
          commissionAmountNgn,
          artistNetAmountNgn,
          releasedAt
        };
      }
    });

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      customerConfirmedAt: prev.customerConfirmedAt || releasedAt,
      settlementStatus: 'eligible_for_payout',
      escrowStatus: 'released',
      orderStage: 'Completed - Earnings Eligible for Payout',
      commissionRatePercent,
      commissionAmountNgn,
      artistNetAmountNgn,
      releasedAt
    }));

    await ledgerStore.mutateArtistWallet(
      settlement.artistId,
      (wallet) => {
        const alreadyMoved = wallet.transactions.some(
          t => (t.reference === settlement.reference || t.orderId === String(orderId)) &&
               (t.type === 'earnings_eligible_credit' || t.type === 'escrow_release_credit')
        );
        if (alreadyMoved) return wallet;

        wallet.pendingEarnings = Math.max(0, wallet.pendingEarnings - grossAmountNgn);
        wallet.availableBalance += artistNetAmountNgn;
        wallet.totalEarnings += artistNetAmountNgn;
        wallet.transactions.unshift({
          id: crypto.randomUUID(),
          reference: settlement.reference,
          orderId: String(orderId),
          type: 'earnings_eligible_credit',
          label: `Earnings Eligible for Payout (${commissionRatePercent}% Artreva commission deducted)`,
          grossAmountNgn,
          commissionRatePercent,
          commissionAmountNgn,
          netAmountNgn: artistNetAmountNgn,
          status: 'Available',
          createdAt: releasedAt
        });
        return wallet;
      },
      { artistUserId: settlement.artistUserId }
    );

    await ledgerStore.appendAuditLog({
      action: 'earnings_eligible_for_payout',
      actorId,
      actorRole,
      orderId: String(orderId),
      artistId: settlement.artistId,
      clientId: settlement.clientId,
      reference: settlement.reference,
      amountNgn: artistNetAmountNgn,
      details: {
        grossAmountNgn,
        commissionRatePercent,
        commissionAmountNgn
      }
    });

    return {
      ok: true,
      duplicate: false,
      orderLedger: updatedLedger,
      commissionRatePercent,
      commissionAmountNgn,
      artistNetAmountNgn
    };
  });
}

// @desc    Customer confirms receipt and satisfaction -> deducts Artreva commission & credits Available Balance
// @route   POST /api/commissions/:id/confirm-delivery
// @access  Private (Client owning order)
exports.confirmDeliverySatisfaction = async (req, res) => {
  try {
    const orderId = req.params.id;
    const commission = await getOrderAndParticipants(orderId);
    if (!commission || commission.client_id !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Payment must be confirmed via Paystack first' });
    }

    if (!orderLedger.delivery?.deliveredAt) {
      return res.status(400).json({
        success: false,
        message: 'Artist has not submitted delivery confirmation yet'
      });
    }

    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({
        success: false,
        message: 'Cannot finalize earnings while an unresolved dispute is open'
      });
    }

    if (
      orderLedger.settlementStatus === 'eligible_for_payout' ||
      orderLedger.escrowStatus === 'released' ||
      orderLedger.settlementStatus === 'refunded' ||
      orderLedger.escrowStatus === 'refunded'
    ) {
      return res.status(400).json({
        success: false,
        message: 'This order payout eligibility has already been finalized'
      });
    }

    const result = await releaseOrderEarningsToAvailable(orderId, req.user.id, 'client');
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, message: result.message });
    }

    await pushOrderNotification(commission.artist_user_id, {
      id: `payout_elig_${orderId}`,
      type: 'earnings_available',
      title: `Earnings Available for Withdrawal: ₦${Number(result.artistNetAmountNgn || 0).toLocaleString()}`,
      body: `${commission.client_name} confirmed receipt & satisfaction. After ${result.commissionRatePercent}% Artreva commission, ₦${Number(result.artistNetAmountNgn || 0).toLocaleString()} moved from Pending Earnings to your Available Balance.`,
      commissionId: orderId,
      created_at: new Date().toISOString()
    });

    res.status(200).json({
      success: true,
      message: `Receipt & satisfaction confirmed. After ${result.commissionRatePercent}% Artreva commission, net earnings (₦${Number(result.artistNetAmountNgn || 0).toLocaleString()}) are now in the artist's Available Balance.`,
      orderLedger: result.orderLedger
    });
  } catch (error) {
    console.error('Confirm delivery error:', error);
    res.status(500).json({ success: false, message: 'Error confirming delivery satisfaction' });
  }
};

// @desc    Customer or artist opens a payment dispute -> pauses payout eligibility on hold
// @route   POST /api/commissions/:id/dispute
// @access  Private (Order participant)
exports.openDispute = async (req, res) => {
  try {
    const orderId = req.params.id;
    const { reason } = req.body || {};
    const cleanReason = String(reason || '').trim();

    if (cleanReason.length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a clear dispute reason (at least 10 characters)'
      });
    }

    const commission = await getOrderAndParticipants(orderId);
    if (!commission || (commission.client_id !== req.user.id && commission.artist_user_id !== req.user.id)) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Disputes can only be raised on paid orders'
      });
    }

    if (
      orderLedger.settlementStatus === 'eligible_for_payout' ||
      orderLedger.escrowStatus === 'released' ||
      orderLedger.settlementStatus === 'refunded' ||
      orderLedger.escrowStatus === 'refunded'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Cannot raise a dispute after earnings have already been cleared or refunded'
      });
    }

    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({ success: false, message: 'A dispute is already open for this order' });
    }

    const disputeRef = ledgerStore.generateReference('DSP');
    const dispute = {
      id: crypto.randomUUID(),
      reference: disputeRef,
      orderId: String(orderId),
      clientId: commission.client_id,
      clientName: commission.client_name,
      artistId: commission.artist_id,
      artistUserId: commission.artist_user_id,
      artistName: commission.artist_name,
      openedByUserId: req.user.id,
      openedByRole: commission.client_id === req.user.id ? 'client' : 'artist',
      amountNgn: orderLedger.agreedPriceNgn || 0,
      reason: cleanReason.slice(0, 1500),
      status: 'open',
      resolution: null,
      resolutionNotes: '',
      createdAt: new Date().toISOString()
    };

    await ledgerStore.mutateDisputes(async (list) => {
      list.unshift(dispute);
    });

    await ledgerStore.mutateEscrows(async (list) => {
      const idx = list.findIndex(e => e.orderId === String(orderId));
      if (idx !== -1) list[idx].status = 'on_hold_dispute';
    });

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      disputeStatus: 'open',
      disputeReference: disputeRef,
      settlementStatus: 'on_hold_dispute',
      escrowStatus: 'on_hold_dispute',
      orderStage: 'Disputed - Payout Eligibility Paused'
    }));

    await ledgerStore.appendAuditLog({
      action: 'dispute_opened',
      actorId: req.user.id,
      actorRole: dispute.openedByRole,
      orderId,
      artistId: commission.artist_id,
      clientId: commission.client_id,
      reference: disputeRef,
      amountNgn: dispute.amountNgn,
      details: { reason: cleanReason.slice(0, 300) }
    });

    res.status(201).json({
      success: true,
      message: 'Dispute opened. Pending earnings remain on hold until reviewed and resolved by Artreva Admin.',
      dispute,
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Open dispute error:', error);
    res.status(500).json({ success: false, message: 'Error opening dispute' });
  }
};

// ==================== ARTIST WALLET, PAYSTACK BANKS & WITHDRAWALS ====================

// @desc    Get approved artist's internal earnings wallet, transactions, bank status & withdrawal history
// @route   GET /api/wallet/me
// @access  Private (Artist)
exports.getMyWallet = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists have an Artreva earnings wallet'
      });
    }

    const fallbackBank = artist.bank_name && artist.account_number
      ? {
          bankName: artist.bank_name,
          bankCode: '',
          accountNumber: artist.account_number,
          accountName: artist.account_name || ''
        }
      : null;

    const subscriptionStore = require('../utils/subscriptionStore');
    const [wallet, allWithdrawals, commissionRatePercent] = await Promise.all([
      ledgerStore.ensureArtistWallet(
        artist.id,
        req.user.id,
        artist.artist_name || artist.account_name || '',
        fallbackBank
      ),
      ledgerStore.getAllWithdrawals(),
      subscriptionStore.getArtistEffectiveCommissionRate(artist.id, req.user.id)
    ]);

    const withdrawals = allWithdrawals
      .filter(w => w.artistId === String(artist.id))
      .map(sanitizeWithdrawalForArtist);

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      wallet: ledgerStore.sanitizeWalletForResponse(wallet, { includeRecipient: true }),
      withdrawals,
      commissionRatePercent,
      providerStatus: paystackService.getProviderStatus()
    });
  } catch (error) {
    console.error('Get wallet error:', error);
    res.status(500).json({ success: false, message: 'Error loading earnings wallet' });
  }
};

// @desc    Get supported Nigerian banks from Paystack List Banks API (cached)
// @route   GET /api/wallet/banks
// @access  Private (Artist)
exports.getNigerianBanks = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await paystackService.listNigerianBanks({ forceRefresh });
    if (!result.ok) {
      return res.status(result.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(result.configured),
        code: result.code,
        message: result.message
      });
    }

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      cached: Boolean(result.cached),
      fetchedAt: result.fetchedAt,
      count: result.banks.length,
      banks: result.banks
    });
  } catch (error) {
    console.error('Get Nigerian banks error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch supported Nigerian banks' });
  }
};

// @desc    Resolve Nigerian bank account holder name automatically via Paystack
// @route   POST /api/wallet/bank-account/resolve (and /verify)
// @access  Private (Artist)
exports.resolveArtistBankAccount = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const wallet = await ledgerStore.ensureArtistWallet(artist.id, req.user.id);
    const bankCode = String(req.body?.bankCode || wallet?.bankAccount?.bankCode || '').trim();
    const bankName = String(req.body?.bankName || wallet?.bankAccount?.bankName || '').trim();
    const accountNumber = String(req.body?.accountNumber || wallet?.bankAccount?.accountNumber || '').trim();

    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Select a supported Nigerian bank and enter a valid 10-digit account number.'
      });
    }

    const resolveRes = await paystackService.resolveBankAccount({ accountNumber, bankCode });
    if (!resolveRes.ok) {
      const status = !resolveRes.configured ? 503 : (resolveRes.code === 'PAYSTACK_NETWORK_ERROR' ? 502 : 400);
      return res.status(status).json({
        success: false,
        configured: Boolean(resolveRes.configured),
        code: resolveRes.code,
        message: resolveRes.message || 'Could not resolve this account number with Paystack.'
      });
    }

    const verifiedAccountName = resolveRes.data.accountName;
    const verificationToken = paystackService.signBankVerificationProof({
      artistId: artist.id,
      bankCode,
      accountNumber,
      accountName: verifiedAccountName
    });

    await ledgerStore.appendAuditLog({
      action: 'artist_bank_account_resolved',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: {
        bankCode,
        bankName,
        accountLast4: accountNumber.slice(-4)
      }
    });

    res.status(200).json({
      success: true,
      message: 'Account name verified via Paystack.',
      verification: {
        bankCode,
        bankName,
        accountNumber,
        accountNumberMasked: ledgerStore.maskAccountNumber(accountNumber),
        accountName: verifiedAccountName,
        verificationStatus: 'Verified',
        verificationToken
      }
    });
  } catch (error) {
    console.error('Resolve artist bank account error:', error);
    res.status(500).json({ success: false, message: 'Error resolving bank account with Paystack' });
  }
};

// @desc    Save artist payout bank/account details (supports Paystack-verified Nigerian banks AND any manual/custom account)
// @route   PUT /api/wallet/bank-account
// @access  Private (Artist)
exports.saveArtistBankAccount = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const manualEntry = Boolean(req.body?.manualEntry);
    const bankCode = String(req.body?.bankCode || '').trim();
    const bankNameInput = String(req.body?.bankName || '').trim();
    const accountNumberRaw = String(req.body?.accountNumber || '').trim().replace(/\s+/g, '');
    const clientAccountName = String(req.body?.accountName || '').trim();
    const verificationToken = String(req.body?.verificationToken || '').trim();
    const accountTypeInput = String(req.body?.accountType || '').trim();
    const routingDetailsInput = String(req.body?.routingDetails || '').trim().slice(0, 120);

    const existingWallet = await ledgerStore.ensureArtistWallet(artist.id, req.user.id);

    let canonicalBankName = bankNameInput;
    let resolvedAccountName = clientAccountName;
    let verificationStatus = 'Saved';
    let recipientCode = '';
    let verifiedAt = null;
    let payoutMethod = 'direct_payout_queue';
    let finalAccountNumber = accountNumberRaw;
    let finalBankCode = bankCode;
    let finalAccountType = accountTypeInput || 'manual';

    const hasValidProof = Boolean(
      !manualEntry &&
      bankCode &&
      /^\d{10}$/.test(accountNumberRaw) &&
      clientAccountName &&
      paystackService.verifyBankVerificationProof({
        artistId: artist.id,
        bankCode,
        accountNumber: accountNumberRaw,
        accountName: clientAccountName,
        token: verificationToken
      })
    );

    let paystackVerified = hasValidProof;

    if (!manualEntry && bankCode && /^\d{10}$/.test(accountNumberRaw)) {
      // Look up canonical bank name from Paystack if available
      const banksResult = await paystackService.listNigerianBanks().catch(() => ({ ok: false }));
      if (banksResult.ok) {
        const matched = banksResult.banks.find(b => b.code === bankCode);
        if (matched) {
          canonicalBankName = matched.name;
          finalAccountType = accountTypeInput || matched.category || 'nigerian_bank';
        }
      }

      if (!paystackVerified && paystackService.isConfigured()) {
        const resolveRes = await paystackService.resolveBankAccount({
          accountNumber: accountNumberRaw,
          bankCode
        });
        if (resolveRes.ok && resolveRes.data?.accountName) {
          resolvedAccountName = resolveRes.data.accountName;
          paystackVerified = true;
        } else if (!clientAccountName || !canonicalBankName) {
          const status = resolveRes.code === 'PAYSTACK_NETWORK_ERROR' ? 502 : 400;
          return res.status(status).json({
            success: false,
            configured: Boolean(resolveRes.configured),
            code: resolveRes.code,
            message: resolveRes.message || 'Could not resolve this account via Paystack. Use manual entry to save any account.'
          });
        }
      }
    }

    if (paystackVerified) {
      verificationStatus = 'Verified';
      verifiedAt = new Date().toISOString();
      const sameBankDetails = Boolean(
        existingWallet?.bankAccount &&
        existingWallet.bankAccount.bankCode === finalBankCode &&
        existingWallet.bankAccount.accountNumber === finalAccountNumber &&
        existingWallet.bankAccount.recipientCode
      );
      recipientCode = sameBankDetails ? existingWallet.bankAccount.recipientCode : '';

      if (!recipientCode && paystackService.isConfigured() && finalBankCode) {
        const recipientRes = await paystackService.createTransferRecipient({
          name: resolvedAccountName,
          accountNumber: finalAccountNumber,
          bankCode: finalBankCode
        });
        if (recipientRes.ok && recipientRes.data?.recipientCode) {
          recipientCode = recipientRes.data.recipientCode;
          payoutMethod = 'paystack_transfer';
        } else if (!isThirdPartyPayoutRestriction(recipientRes) && recipientRes.configured && !manualEntry) {
          // Even if recipient creation fails for another reason, keep direct payout available rather than blocking the artist
          recipientCode = '';
          payoutMethod = 'direct_payout_queue';
        }
      } else if (recipientCode) {
        payoutMethod = 'paystack_transfer';
      }
    } else {
      // Any-account / direct manual validation
      const validation = validateAnyPayoutAccountInput({
        bankName: canonicalBankName,
        bankCode: finalBankCode,
        accountNumber: accountNumberRaw,
        accountName: resolvedAccountName,
        accountType: finalAccountType,
        routingDetails: routingDetailsInput
      });
      if (!validation.ok) {
        return res.status(400).json({
          success: false,
          message: validation.message
        });
      }
      canonicalBankName = validation.data.bankName;
      finalBankCode = validation.data.bankCode;
      finalAccountNumber = validation.data.accountNumber;
      resolvedAccountName = validation.data.accountName;
      finalAccountType = validation.data.accountType;
      verificationStatus = 'Saved';
      payoutMethod = 'direct_payout_queue';
    }

    const savedAt = new Date().toISOString();
    const maskedNumber = ledgerStore.maskAccountNumber(finalAccountNumber);
    const note = recipientCode
      ? `Verified via Paystack on ${new Date(verifiedAt).toLocaleDateString()} · Instant Paystack recipient active.`
      : verificationStatus === 'Verified'
        ? `Account verified on ${new Date(verifiedAt).toLocaleDateString()} · Withdrawals queued for direct payout.`
        : `Payout account saved on ${new Date(savedAt).toLocaleDateString()} · Ready for withdrawal requests.`;

    const updatedWallet = await ledgerStore.mutateArtistWallet(
      artist.id,
      (w) => {
        w.bankAccount = {
          bankName: canonicalBankName,
          bankCode: finalBankCode,
          accountNumber: finalAccountNumber,
          accountNumberMasked: maskedNumber,
          accountName: resolvedAccountName,
          accountType: finalAccountType,
          routingDetails: routingDetailsInput,
          recipientCode,
          payoutMethod,
          verificationStatus,
          verifiedAt,
          savedAt
        };
        w.bankVerificationStatus = verificationStatus;
        w.verifiedAt = verifiedAt;
        w.bankVerificationNote = note;
        return w;
      },
      { artistUserId: req.user.id, artistName: artist.artist_name || artist.account_name }
    );

    await ledgerStore.appendAuditLog({
      action: verificationStatus === 'Verified' ? 'artist_bank_verified_and_saved' : 'artist_bank_account_saved',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: {
        bankName: canonicalBankName,
        bankCode: finalBankCode,
        accountLast4: finalAccountNumber.slice(-4),
        verificationStatus,
        payoutMethod,
        hasRecipientCode: Boolean(recipientCode)
      }
    });

    res.status(200).json({
      success: true,
      message: recipientCode
        ? 'Verified bank details saved and Paystack transfer recipient linked.'
        : 'Payout account saved! You can now initiate withdrawals using this account.',
      wallet: ledgerStore.sanitizeWalletForResponse(updatedWallet, { includeRecipient: true })
    });
  } catch (error) {
    console.error('Save payout bank account error:', error);
    res.status(500).json({ success: false, message: 'Error saving payout account details' });
  }
};

// @desc    Artist requests withdrawal strictly from Available Balance (via Paystack Transfers or direct payout queue)
// @route   POST /api/wallet/withdraw
// @access  Private (Artist)
exports.requestWithdrawal = async (req, res) => {
  let reserved = false;
  let artistIdForRollback = null;
  let amountForRollback = 0;

  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const amountNgn = parsePositiveNgn(req.body?.amountNgn);
    if (!amountNgn || amountNgn < 1000) {
      return res.status(400).json({
        success: false,
        message: 'Minimum withdrawal amount is ₦1,000'
      });
    }

    const fallbackBank = artist.bank_name && artist.account_number
      ? {
          bankName: artist.bank_name,
          bankCode: '',
          accountNumber: artist.account_number,
          accountName: artist.account_name || ''
        }
      : null;

    const wallet = await ledgerStore.ensureArtistWallet(
      artist.id,
      req.user.id,
      artist.artist_name || artist.account_name || '',
      fallbackBank
    );

    if (!wallet.bankAccount?.accountNumber || !wallet.bankAccount?.bankName) {
      return res.status(400).json({
        success: false,
        message: 'Add a bank or payout account in your Earnings Wallet before requesting a withdrawal'
      });
    }

    if (amountNgn > wallet.availableBalance) {
      return res.status(400).json({
        success: false,
        message: `Insufficient Available Balance (₦${wallet.availableBalance.toLocaleString()}). Pending Earnings (₦${wallet.pendingEarnings.toLocaleString()}) cannot be withdrawn until completed and confirmed.`
      });
    }

    const withdrawalRef = ledgerStore.generateReference('WDR');
    artistIdForRollback = artist.id;
    amountForRollback = amountNgn;

    // Atomically reserve funds BEFORE initiating transfer so concurrent requests cannot overspend
    await ledgerStore.mutateArtistWallet(artist.id, (w) => {
      if (amountNgn > w.availableBalance) {
        throw new Error('INSUFFICIENT_AVAILABLE_BALANCE');
      }
      w.availableBalance -= amountNgn;
      w.pendingWithdrawalBalance = (w.pendingWithdrawalBalance || 0) + amountNgn;
      return w;
    });
    reserved = true;

    let transferRes = null;
    if (paystackService.isConfigured() && wallet.bankAccount.recipientCode) {
      transferRes = await paystackService.initiateTransfer({
        amountNgn,
        recipientCode: wallet.bankAccount.recipientCode,
        reference: withdrawalRef,
        reason: `Artreva artist payout (${artist.artist_name || artist.account_name || artist.id})`
      });
    }

    const fallbackDecision = shouldQueueManualPayoutFallback(transferRes, wallet.bankAccount);
    const viaPaystackTransfer = Boolean(transferRes && transferRes.ok);
    const paystackStatus = viaPaystackTransfer
      ? String(transferRes.data?.status || 'pending').toLowerCase()
      : 'queued';

    const initialStatus = viaPaystackTransfer
      ? (paystackStatus === 'otp' || paystackStatus === 'pending' ? 'Pending' : 'Processing')
      : 'Pending';

    const payoutChannel = viaPaystackTransfer ? 'paystack_transfer' : 'direct_payout_queue';

    const withdrawalRecord = {
      id: crypto.randomUUID(),
      reference: withdrawalRef,
      artistId: String(artist.id),
      artistUserId: req.user.id,
      artistName: artist.artist_name || artist.account_name || 'Artist',
      amountNgn,
      currency: 'NGN',
      payoutChannel,
      recipientCode: wallet.bankAccount.recipientCode || '',
      transferCode: viaPaystackTransfer ? (transferRes.data?.transferCode || '') : '',
      paystackTransferId: viaPaystackTransfer ? (transferRes.data?.id || null) : null,
      paystackRawStatus: paystackStatus,
      fallbackReason: viaPaystackTransfer ? '' : fallbackDecision.reason,
      providerNote: viaPaystackTransfer ? '' : fallbackDecision.note,
      bankAccount: {
        bankName: wallet.bankAccount.bankName,
        bankCode: wallet.bankAccount.bankCode || '',
        accountNumber: wallet.bankAccount.accountNumber,
        accountNumberMasked: wallet.bankAccount.accountNumberMasked || ledgerStore.maskAccountNumber(wallet.bankAccount.accountNumber),
        accountName: wallet.bankAccount.accountName || artist.account_name || '',
        accountType: wallet.bankAccount.accountType || '',
        routingDetails: wallet.bankAccount.routingDetails || ''
      },
      status: initialStatus,
      createdAt: new Date().toISOString(),
      completedAt: null
    };

    const updatedWallet = await ledgerStore.mutateArtistWallet(artist.id, (w) => {
      w.transactions.unshift({
        id: crypto.randomUUID(),
        reference: withdrawalRef,
        type: 'withdrawal_requested',
        label: viaPaystackTransfer
          ? `Withdrawal Initiated (${w.bankAccount.bankName})`
          : `Withdrawal Requested (${w.bankAccount.bankName})`,
        grossAmountNgn: amountNgn,
        commissionAmountNgn: 0,
        netAmountNgn: amountNgn,
        status: initialStatus,
        createdAt: new Date().toISOString()
      });
      return w;
    });

    await ledgerStore.mutateWithdrawals(async (list) => {
      list.unshift(withdrawalRecord);
    });

    await ledgerStore.appendAuditLog({
      action: viaPaystackTransfer ? 'withdrawal_initiated' : 'withdrawal_queued_direct_payout',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      reference: withdrawalRef,
      amountNgn,
      details: {
        payoutChannel,
        recipientCode: wallet.bankAccount.recipientCode || null,
        transferCode: withdrawalRecord.transferCode || null,
        paystackStatus,
        fallbackReason: withdrawalRecord.fallbackReason || null
      }
    });

    const responseMessage = viaPaystackTransfer
      ? (paystackStatus === 'otp'
          ? 'Withdrawal created on Paystack and awaiting Paystack transfer OTP/approval.'
          : 'Withdrawal initiated via Paystack. Status will update to Successful once confirmed.')
      : `Withdrawal of ₦${amountNgn.toLocaleString()} submitted to ${wallet.bankAccount.bankName} (${withdrawalRecord.bankAccount.accountNumberMasked}) and queued for payout settlement.`;

    res.status(201).json({
      success: true,
      message: responseMessage,
      withdrawal: sanitizeWithdrawalForArtist(withdrawalRecord),
      wallet: ledgerStore.sanitizeWalletForResponse(updatedWallet, { includeRecipient: true })
    });
  } catch (error) {
    if (reserved && artistIdForRollback && amountForRollback > 0) {
      await ledgerStore.mutateArtistWallet(artistIdForRollback, (w) => {
        w.pendingWithdrawalBalance = Math.max(0, (w.pendingWithdrawalBalance || 0) - amountForRollback);
        w.availableBalance += amountForRollback;
        return w;
      }).catch(() => {});
    }
    if (error.message === 'INSUFFICIENT_AVAILABLE_BALANCE') {
      return res.status(400).json({
        success: false,
        message: 'Insufficient Available Balance for this withdrawal'
      });
    }
    console.error('Request withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Error submitting withdrawal request' });
  }
};

// @desc    Artist checks live transfer / payout status for a pending/processing withdrawal
// @route   POST /api/wallet/withdrawals/:reference/verify
// @access  Private (Artist owning withdrawal)
exports.verifyArtistWithdrawal = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const reference = String(req.params.reference || '').trim();
    const withdrawals = await ledgerStore.getAllWithdrawals();
    const target = withdrawals.find(w => w.reference === reference && w.artistId === String(artist.id));
    if (!target) {
      return res.status(404).json({ success: false, message: 'Withdrawal record not found' });
    }

    if (target.status === 'Successful' || target.status === 'Failed') {
      return res.status(200).json({
        success: true,
        message: `Withdrawal is already ${target.status}.`,
        withdrawal: sanitizeWithdrawalForArtist(target)
      });
    }

    if (target.payoutChannel === 'direct_payout_queue' || !target.transferCode) {
      return res.status(200).json({
        success: true,
        message: 'Withdrawal is queued for direct payout settlement by Artreva Finance.',
        withdrawal: sanitizeWithdrawalForArtist(target)
      });
    }

    const verifyRes = await paystackService.verifyTransfer(target.reference);
    if (!verifyRes.ok) {
      return res.status(verifyRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(verifyRes.configured),
        message: verifyRes.message
      });
    }

    const psStatus = String(verifyRes.data?.status || '').toLowerCase();
    if (psStatus === 'success') {
      const settled = await settlePaystackTransfer(target.reference, 'Successful', verifyRes.data, `artist:${req.user.id}`);
      return res.status(200).json({
        success: true,
        message: 'Paystack confirmed transfer completion.',
        withdrawal: sanitizeWithdrawalForArtist(settled.withdrawal)
      });
    }
    if (psStatus === 'failed' || psStatus === 'reversed') {
      const settled = await settlePaystackTransfer(target.reference, 'Failed', verifyRes.data, `artist:${req.user.id}`);
      return res.status(200).json({
        success: true,
        message: 'Transfer failed on Paystack. Funds were returned to Available Balance.',
        withdrawal: sanitizeWithdrawalForArtist(settled.withdrawal)
      });
    }

    return res.status(200).json({
      success: true,
      message: `Paystack transfer status is currently "${psStatus || 'pending'}".`,
      withdrawal: sanitizeWithdrawalForArtist(target)
    });
  } catch (error) {
    console.error('Verify artist withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Unable to check transfer status with Paystack' });
  }
};

// ==================== ADMIN FINANCIAL CONTROLS ====================

async function buildAdminFinancialPayload(query = {}) {
  const subscriptionStore = require('../utils/subscriptionStore');
  const [
    settings,
    payments,
    settlements,
    walletsMap,
    withdrawals,
    disputes,
    auditLogs,
    orderLedgersMap,
    storeCommissions,
    { data: dbCommissions },
    subscriptionPayments,
    { data: dbArtists }
  ] = await Promise.all([
    ledgerStore.getSettings(),
    ledgerStore.getAllPayments(),
    ledgerStore.getAllEscrows(),
    ledgerStore.getAllWallets(),
    ledgerStore.getAllWithdrawals(),
    ledgerStore.getAllDisputes(),
    ledgerStore.getAuditLogs(300),
    ledgerStore.getAllOrderLedgers(),
    readJson(COMMISSIONS_KEY, { items: [] }),
    supabaseAdmin.from('commissions').select('*').order('created_at', { ascending: false }),
    subscriptionStore.getAllSubscriptionPayments(),
    supabaseAdmin.from('artists').select('id, user_id, account_name')
  ]);

  const rawWallets = Object.values(walletsMap || {});
  const sanitizedWallets = rawWallets.map(w => ledgerStore.sanitizeWalletForResponse(w, { includeRecipient: true, includeFullAccount: true }));

  const mergedOrderMap = new Map();
  for (const c of (dbCommissions || [])) mergedOrderMap.set(String(c.id), c);
  for (const c of (Array.isArray(storeCommissions?.items) ? storeCommissions.items : [])) {
    mergedOrderMap.set(String(c.id), { ...(mergedOrderMap.get(String(c.id)) || {}), ...c });
  }
  const commissions = Array.from(mergedOrderMap.values()).sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
  );

  const artistNameById = new Map();
  for (const w of rawWallets) {
    if (w.artistId && w.artistName) artistNameById.set(String(w.artistId), w.artistName);
  }
  for (const a of (dbArtists || [])) {
    if (a.id && a.account_name && !artistNameById.has(String(a.id))) {
      artistNameById.set(String(a.id), a.account_name);
    }
  }

  const clientNameById = new Map();
  for (const p of (payments || [])) {
    if (p.clientId && p.clientName && !clientNameById.has(String(p.clientId))) {
      clientNameById.set(String(p.clientId), p.clientName);
    }
  }

  const breakdown = computeFinancialBreakdown({
    payments,
    settlements,
    subscriptionPayments,
    withdrawals,
    orderLedgersMap,
    ordersMap: mergedOrderMap,
    artistNameById,
    clientNameById,
    dateFilterParams: {
      period: query.period || 'all',
      startDate: query.startDate || null,
      endDate: query.endDate || null
    }
  });

  // All-time breakdown for overall summary integrity
  const allTimeBreakdown = query.period && query.period !== 'all'
    ? computeFinancialBreakdown({
        payments,
        settlements,
        subscriptionPayments,
        withdrawals,
        orderLedgersMap,
        ordersMap: mergedOrderMap,
        artistNameById,
        clientNameById,
        dateFilterParams: { period: 'all' }
      })
    : breakdown;

  const isPendingSettlement = (s) =>
    s.status === 'pending_earnings' || s.status === 'held' || s.status === 'release_requested' || s.status === 'on_hold_dispute';
  const isClearedSettlement = (s) =>
    s.status === 'eligible_for_payout' || s.status === 'released';

  const summary = {
    totalGrossPaymentsNgn: payments
      .filter(p => p.status === 'confirmed')
      .reduce((sum, p) => sum + Number(p.amountNgn || 0), 0),
    totalPendingSettlementsNgn: settlements
      .filter(isPendingSettlement)
      .reduce((sum, e) => sum + Number(e.grossAmountNgn || 0), 0),
    totalHeldInEscrowNgn: settlements
      .filter(isPendingSettlement)
      .reduce((sum, e) => sum + Number(e.grossAmountNgn || 0), 0),
    totalReleasedNetToArtistsNgn: settlements
      .filter(isClearedSettlement)
      .reduce((sum, e) => sum + Number(e.artistNetAmountNgn || 0), 0),
    totalArtrevaCommissionsNgn: allTimeBreakdown.revenueSummary.commissionRevenueNgn,
    totalSubscriptionRevenueNgn: allTimeBreakdown.revenueSummary.subscriptionRevenueNgn,
    totalArtrevaRevenueNgn: allTimeBreakdown.revenueSummary.totalRevenueNgn,
    totalPendingArtistEarningsNgn: rawWallets.reduce((sum, w) => sum + Number(w.pendingEarnings || 0), 0),
    totalAvailableArtistBalancesNgn: rawWallets.reduce((sum, w) => sum + Number(w.availableBalance || 0), 0),
    totalWithdrawnNgn: rawWallets.reduce((sum, w) => sum + Number(w.totalWithdrawn || 0), 0),
    openDisputesCount: disputes.filter(d => d.status === 'open').length,
    pendingWithdrawalsCount: withdrawals.filter(w => w.status === 'Pending' || w.status === 'Processing').length
  };

  const enrichedOrders = commissions.map(c => ({
    ...c,
    financial: orderLedgersMap[String(c.id)] || null
  }));

  return {
    summary,
    dateFilter: breakdown.dateFilter,
    revenueSummary: breakdown.revenueSummary,
    revenueSeries: breakdown.revenueSeries,
    commissionTransactions: breakdown.commissionTransactions,
    subscriptionTransactions: breakdown.subscriptionTransactions,
    refundsAndReversals: breakdown.refundsAndReversals,
    paymentsFiltered: breakdown.paymentsFiltered,
    withdrawalsFiltered: breakdown.withdrawalsFiltered,
    settings,
    providerStatus: paystackService.getProviderStatus(),
    payments,
    settlements,
    escrows: settlements,
    wallets: sanitizedWallets,
    withdrawals,
    disputes,
    auditLogs,
    orders: enrichedOrders
  };
}

// @desc    Admin financial overview across revenue, payments, settlements, wallets, withdrawals, disputes
// @route   GET /api/admin/finances/overview
// @access  Private (Admin)
exports.getAdminFinancialOverview = async (req, res) => {
  try {
    const payload = await buildAdminFinancialPayload(req.query || {});
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    console.error('Admin financial overview error:', error);
    res.status(500).json({ success: false, message: 'Error loading financial overview' });
  }
};

// @desc    Export verified financial revenue and transactions CSV report
// @route   GET /api/admin/finances/export
// @access  Private (Admin)
exports.exportAdminFinancialReport = async (req, res) => {
  try {
    const query = req.query || {};
    const section = String(query.section || 'overview').toLowerCase();
    const payload = await buildAdminFinancialPayload(query);
    const csv = buildFinancialCsvReport({
      section,
      breakdown: payload,
      summary: payload.summary
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="artreva-finance-${section}-${stamp}.csv"`);
    res.set('Cache-Control', 'no-store');
    res.status(200).send(csv);
  } catch (error) {
    console.error('Export admin financial report error:', error);
    res.status(500).json({ success: false, message: 'Error exporting financial report' });
  }
};

// @desc    Admin configures Artreva commission percentage
// @route   PUT /api/admin/finances/commission
// @access  Private (Admin)
exports.updateCommissionRate = async (req, res) => {
  try {
    const rate = Number(req.body?.commissionRatePercent);
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
      return res.status(400).json({
        success: false,
        message: 'Commission percentage must be between 0% and 50%'
      });
    }

    const roundedRate = Math.round(rate * 100) / 100;
    const settings = await ledgerStore.updateSettings(
      { commissionRatePercent: roundedRate },
      req.admin?.id || req.user?.id
    );

    await ledgerStore.appendAuditLog({
      action: 'commission_rate_updated',
      actorId: req.admin?.id || req.user?.id,
      actorRole: 'admin',
      details: { commissionRatePercent: roundedRate }
    });

    res.status(200).json({
      success: true,
      message: `Artreva commission rate set to ${roundedRate}%`,
      settings
    });
  } catch (error) {
    console.error('Update commission rate error:', error);
    res.status(500).json({ success: false, message: 'Error updating commission rate' });
  }
};

// @desc    Admin resolves a payment dispute (make earnings eligible for artist, refund via Paystack, or dismiss)
// @route   POST /api/admin/finances/disputes/:id/resolve
// @access  Private (Admin)
exports.resolveDispute = async (req, res) => {
  try {
    const disputeId = req.params.id;
    const { resolution, resolutionNotes } = req.body || {};
    const allowed = ['release_to_artist', 'refund_to_customer', 'dismiss_continue'];

    if (!allowed.includes(resolution)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid resolution choice'
      });
    }

    const disputes = await ledgerStore.getAllDisputes();
    const targetDispute = disputes.find(d => d.id === disputeId || d.reference === disputeId);
    if (!targetDispute) {
      return res.status(404).json({ success: false, message: 'Dispute not found' });
    }
    if (targetDispute.status !== 'open') {
      return res.status(400).json({ success: false, message: 'Dispute is already resolved' });
    }

    const settlements = await ledgerStore.getAllEscrows();
    const settlement = settlements.find(e => e.orderId === targetDispute.orderId);
    const adminActorId = req.admin?.id || req.user?.id || 'admin';

    if (resolution === 'refund_to_customer' && settlement) {
      const refundRes = await paystackService.refundTransaction({
        transactionReference: settlement.paymentReference,
        amountNgn: settlement.grossAmountNgn,
        merchantNote: String(resolutionNotes || targetDispute.reason).slice(0, 240)
      });

      if (!refundRes.ok) {
        return res.status(refundRes.configured ? 502 : 503).json({
          success: false,
          configured: Boolean(refundRes.configured),
          code: refundRes.code,
          message: refundRes.message
        });
      }

      const refundStatus = String(refundRes.data?.status || '').toLowerCase();
      const immediateRefunded = refundStatus === 'processed';

      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === targetDispute.orderId);
        if (idx !== -1) {
          list[idx].status = immediateRefunded ? 'refunded' : 'refund_requested';
          if (immediateRefunded) list[idx].refundedAt = new Date().toISOString();
        }
      });

      if (immediateRefunded) {
        await ledgerStore.mutateArtistWallet(settlement.artistId, (wallet) => {
          const dup = wallet.transactions.some(
            t => t.reference === settlement.reference && t.type === 'order_refund_reversal'
          );
          if (dup) return wallet;
          wallet.pendingEarnings = Math.max(0, wallet.pendingEarnings - settlement.grossAmountNgn);
          wallet.transactions.unshift({
            id: crypto.randomUUID(),
            reference: settlement.reference,
            orderId: settlement.orderId,
            type: 'order_refund_reversal',
            label: 'Order Refunded to Customer via Paystack (Dispute Resolution)',
            grossAmountNgn: settlement.grossAmountNgn,
            commissionAmountNgn: 0,
            netAmountNgn: 0,
            status: 'Refunded',
            createdAt: new Date().toISOString()
          });
          return wallet;
        });
      }
    }

    let resolvedRecord = null;
    await ledgerStore.mutateDisputes(async (list) => {
      const idx = list.findIndex(d => d.id === targetDispute.id);
      if (idx !== -1) {
        list[idx] = {
          ...list[idx],
          status: 'resolved',
          resolution,
          resolutionNotes: String(resolutionNotes || '').trim().slice(0, 1000),
          resolvedByAdminId: adminActorId,
          resolvedAt: new Date().toISOString()
        };
        resolvedRecord = list[idx];
      }
    });

    if (resolution === 'release_to_artist') {
      await ledgerStore.upsertOrderLedger(targetDispute.orderId, (prev) => ({
        ...prev,
        disputeStatus: 'resolved'
      }));
      const releaseRes = await releaseOrderEarningsToAvailable(targetDispute.orderId, adminActorId, 'admin');
      if (!releaseRes.ok) {
        return res.status(releaseRes.status || 400).json({ success: false, message: releaseRes.message });
      }
    } else if (resolution === 'refund_to_customer') {
      await ledgerStore.upsertOrderLedger(targetDispute.orderId, (prev) => ({
        ...prev,
        disputeStatus: 'resolved',
        settlementStatus: 'refunded',
        escrowStatus: 'refunded',
        orderStage: 'Dispute Resolved - Paystack Refund Initiated'
      }));
    } else {
      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === targetDispute.orderId);
        if (idx !== -1) list[idx].status = 'pending_earnings';
      });
      await ledgerStore.upsertOrderLedger(targetDispute.orderId, (prev) => ({
        ...prev,
        disputeStatus: 'resolved',
        settlementStatus: 'pending_earnings',
        escrowStatus: 'held',
        orderStage: 'Dispute Dismissed - Pending Artist Completion'
      }));
    }

    await ledgerStore.appendAuditLog({
      action: 'dispute_resolved',
      actorId: adminActorId,
      actorRole: 'admin',
      orderId: targetDispute.orderId,
      artistId: targetDispute.artistId,
      clientId: targetDispute.clientId,
      reference: targetDispute.reference,
      amountNgn: targetDispute.amountNgn,
      details: { resolution, resolutionNotes: resolvedRecord?.resolutionNotes || '' }
    });

    res.status(200).json({
      success: true,
      message: `Dispute resolved (${resolution.replace(/_/g, ' ')})`,
      dispute: resolvedRecord
    });
  } catch (error) {
    console.error('Resolve dispute error:', error);
    res.status(500).json({ success: false, message: 'Error resolving dispute' });
  }
};

// @desc    Admin finalizes payout eligibility for a customer-confirmed order
// @route   POST /api/admin/finances/settlements/:orderId/release (and legacy /escrow/:orderId/release-request)
// @access  Private (Admin)
exports.adminReleaseOrderEarnings = async (req, res) => {
  try {
    const orderId = String(req.params.orderId);
    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Order does not have a confirmed Paystack payment' });
    }
    if (!orderLedger.customerConfirmedAt) {
      return res.status(400).json({ success: false, message: 'Customer satisfaction confirmation is required before clearing earnings' });
    }
    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({ success: false, message: 'Resolve open dispute before clearing earnings' });
    }

    const adminActorId = req.admin?.id || req.user?.id || 'admin';
    const result = await releaseOrderEarningsToAvailable(orderId, adminActorId, 'admin');
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, message: result.message });
    }

    res.status(200).json({
      success: true,
      message: result.duplicate
        ? 'Earnings were already cleared to artist Available Balance.'
        : 'Net earnings moved to artist Available Balance.'
    });
  } catch (error) {
    console.error('Admin release earnings error:', error);
    res.status(500).json({ success: false, message: 'Error releasing order earnings' });
  }
};

// @desc    Admin verifies a pending/processing Paystack withdrawal directly via Paystack API
// @route   POST /api/admin/finances/withdrawals/:id/verify
// @access  Private (Admin)
exports.adminVerifyWithdrawal = async (req, res) => {
  try {
    const idOrRef = String(req.params.id || '').trim();
    const withdrawals = await ledgerStore.getAllWithdrawals();
    const target = withdrawals.find(w => w.id === idOrRef || w.reference === idOrRef);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Withdrawal record not found' });
    }

    if (target.status === 'Successful' || target.status === 'Failed') {
      return res.status(200).json({
        success: true,
        message: `Withdrawal is already ${target.status}.`,
        withdrawal: target
      });
    }

    const verifyRes = await paystackService.verifyTransfer(target.reference);
    if (!verifyRes.ok) {
      return res.status(verifyRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(verifyRes.configured),
        message: verifyRes.message
      });
    }

    const adminActorId = req.admin?.id || req.user?.id || 'admin';
    const psStatus = String(verifyRes.data?.status || '').toLowerCase();

    if (psStatus === 'success') {
      const settled = await settlePaystackTransfer(target.reference, 'Successful', verifyRes.data, `admin:${adminActorId}`);
      return res.status(200).json({
        success: true,
        message: `Paystack confirmed transfer ${target.reference} as Successful.`,
        withdrawal: settled.withdrawal
      });
    }

    if (psStatus === 'failed' || psStatus === 'reversed') {
      const settled = await settlePaystackTransfer(target.reference, 'Failed', verifyRes.data, `admin:${adminActorId}`);
      return res.status(200).json({
        success: true,
        message: `Paystack reported transfer ${target.reference} as Failed. Funds returned to artist Available Balance.`,
        withdrawal: settled.withdrawal
      });
    }

    await ledgerStore.appendAuditLog({
      action: 'admin_withdrawal_status_checked',
      actorId: adminActorId,
      actorRole: 'admin',
      artistId: target.artistId,
      reference: target.reference,
      amountNgn: target.amountNgn,
      details: { paystackStatus: psStatus }
    });

    return res.status(200).json({
      success: true,
      message: `Paystack transfer status is currently "${psStatus || 'pending'}".`,
      withdrawal: target
    });
  } catch (error) {
    console.error('Admin verify withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Error verifying Paystack transfer status' });
  }
};

// @desc    Admin marks a queued/pending withdrawal as Paid (completes direct bank payout settlement)
// @route   POST /api/admin/finances/withdrawals/:id/complete
// @access  Private (Admin)
exports.adminCompleteWithdrawal = async (req, res) => {
  try {
    const idOrRef = String(req.params.id || '').trim();
    const payoutReference = String(req.body?.payoutReference || '').trim().slice(0, 100);
    const withdrawals = await ledgerStore.getAllWithdrawals();
    const target = withdrawals.find(w => w.id === idOrRef || w.reference === idOrRef);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Withdrawal record not found' });
    }

    if (target.status === 'Successful') {
      return res.status(200).json({
        success: true,
        message: 'Withdrawal is already marked Successful.',
        withdrawal: target
      });
    }
    if (target.status === 'Failed') {
      return res.status(400).json({
        success: false,
        message: 'Cannot complete a withdrawal whose funds were already refunded to Available Balance.'
      });
    }

    const adminActorId = req.admin?.id || req.user?.id || 'admin';
    const settled = await settlePaystackTransfer(
      target.reference,
      'Successful',
      { payoutReference },
      `admin:${adminActorId}`
    );

    if (!settled.ok) {
      return res.status(400).json({ success: false, message: settled.message || 'Unable to complete withdrawal' });
    }

    if (settled.transitioned) {
      await pushOrderNotification(target.artistUserId, {
        id: `wdr_paid_${target.reference}`,
        type: 'withdrawal_completed',
        title: `Withdrawal Paid: ₦${Number(target.amountNgn || 0).toLocaleString()}`,
        body: `Your withdrawal (${target.reference}) to ${target.bankAccount?.bankName || 'your account'} (${target.bankAccount?.accountNumberMasked || ''}) has been completed.`,
        created_at: new Date().toISOString()
      });
    }

    return res.status(200).json({
      success: true,
      message: `Withdrawal ${target.reference} marked as Successful.`,
      withdrawal: settled.withdrawal
    });
  } catch (error) {
    console.error('Admin complete withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Error marking withdrawal as paid' });
  }
};

// @desc    Admin cancels/rejects a queued withdrawal and returns funds to artist Available Balance
// @route   POST /api/admin/finances/withdrawals/:id/reject
// @access  Private (Admin)
exports.adminRejectWithdrawal = async (req, res) => {
  try {
    const idOrRef = String(req.params.id || '').trim();
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || 'Returned to wallet by admin';
    const withdrawals = await ledgerStore.getAllWithdrawals();
    const target = withdrawals.find(w => w.id === idOrRef || w.reference === idOrRef);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Withdrawal record not found' });
    }

    if (target.status === 'Failed') {
      return res.status(200).json({
        success: true,
        message: 'Withdrawal was already refunded to artist Available Balance.',
        withdrawal: target
      });
    }
    if (target.status === 'Successful') {
      return res.status(400).json({
        success: false,
        message: 'Cannot refund a withdrawal that has already been marked Successful.'
      });
    }

    const adminActorId = req.admin?.id || req.user?.id || 'admin';
    const settled = await settlePaystackTransfer(
      target.reference,
      'Failed',
      { reason },
      `admin:${adminActorId}`
    );

    if (!settled.ok) {
      return res.status(400).json({ success: false, message: settled.message || 'Unable to refund withdrawal' });
    }

    if (settled.transitioned) {
      await pushOrderNotification(target.artistUserId, {
        id: `wdr_ret_${target.reference}`,
        type: 'withdrawal_failed',
        title: `Withdrawal Returned: ₦${Number(target.amountNgn || 0).toLocaleString()}`,
        body: `Your withdrawal (${target.reference}) was returned to your Available Balance (${reason}). You can re-initiate anytime.`,
        created_at: new Date().toISOString()
      });
    }

    return res.status(200).json({
      success: true,
      message: `Withdrawal ${target.reference} refunded to artist Available Balance.`,
      withdrawal: settled.withdrawal
    });
  } catch (error) {
    console.error('Admin reject withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Error returning withdrawal funds' });
  }
};

// @desc    Paystack provider configuration status check (no secrets exposed)
// @route   GET /api/payments/provider-status
// @access  Private
exports.getProviderStatus = async (_req, res) => {
  const settings = await ledgerStore.getSettings();
  res.status(200).json({
    success: true,
    providerStatus: paystackService.getProviderStatus(),
    commissionRatePercent: settings.commissionRatePercent
  });
};
