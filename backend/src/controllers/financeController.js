const crypto = require('crypto');
const path = require('path');
const { supabaseAdmin } = require('../config/supabase');
const paystackService = require('../services/paystackService');
const ledgerStore = require('../utils/ledgerStore');
const { saveUploadFile } = require('../utils/uploadHelper');

const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { _helpers: msgHelpers } = require('./messageController');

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

/**
 * Shared idempotent transfer settlement helper called by Paystack transfer webhooks
 * and explicit Paystack /transfer/verify/:reference syncs.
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
            label: 'Withdrawal Failed — Funds Returned to Available Balance',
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
        actorRole: actorId.startsWith('admin:') ? 'admin' : 'provider',
        artistId: updatedWithdrawal.artistId,
        reference: updatedWithdrawal.reference,
        amountNgn: updatedWithdrawal.amountNgn,
        details: {
          transferCode: updatedWithdrawal.transferCode || null,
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

    const settings = await ledgerStore.getSettings();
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
          commissionPercentOnCompletion: settings.commissionRatePercent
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

    // 1. CUSTOMER PAYMENT CONFIRMED VIA PAYSTACK
    if (eventType === 'charge.success') {
      if (!reference) {
        return res.status(400).json({ success: false, message: 'Missing transaction reference' });
      }
      const result = await confirmPaystackPayment(reference, eventData, 'paystack_webhook');
      if (!result.ok) {
        if (result.code === 'PAYMENT_NOT_FOUND') {
          return res.status(200).json({ success: true, ignored: true, message: 'Reference not owned by commission ledger' });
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

    // 3. REFUND PROCESSED EVENT FROM PAYSTACK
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
      }
      return res.status(200).json({ success: true, message: 'Refund event processed' });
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

    const settings = await ledgerStore.getSettings();
    const grossAmountNgn = Number(settlement.grossAmountNgn);
    const commissionRatePercent = Number(settlement.lockedCommissionRatePercent ?? settings.commissionRatePercent);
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

    const [wallet, allWithdrawals, settings] = await Promise.all([
      ledgerStore.ensureArtistWallet(
        artist.id,
        req.user.id,
        artist.artist_name || artist.account_name || '',
        fallbackBank
      ),
      ledgerStore.getAllWithdrawals(),
      ledgerStore.getSettings()
    ]);

    const withdrawals = allWithdrawals.filter(w => w.artistId === String(artist.id));

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      wallet: ledgerStore.sanitizeWalletForResponse(wallet, { includeRecipient: true }),
      withdrawals,
      commissionRatePercent: settings.commissionRatePercent,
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

// @desc    Confirm and save Paystack-verified bank details + create/reuse Paystack Transfer Recipient
// @route   PUT /api/wallet/bank-account
// @access  Private (Artist)
exports.saveArtistBankAccount = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const bankCode = String(req.body?.bankCode || '').trim();
    const bankNameInput = String(req.body?.bankName || '').trim();
    const accountNumber = String(req.body?.accountNumber || '').trim();
    const clientAccountName = String(req.body?.accountName || '').trim();
    const verificationToken = String(req.body?.verificationToken || '').trim();

    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Select a valid bank from the Nigerian bank list and enter a 10-digit account number.'
      });
    }

    // Look up canonical bank name from Paystack list (so manual bank names cannot be spoofed)
    let canonicalBankName = bankNameInput;
    const banksResult = await paystackService.listNigerianBanks();
    if (banksResult.ok) {
      const matched = banksResult.banks.find(b => b.code === bankCode);
      if (!matched) {
        return res.status(400).json({
          success: false,
          message: 'Selected bank code is not in Paystack\'s supported Nigerian bank list.'
        });
      }
      canonicalBankName = matched.name;
    } else if (!banksResult.configured) {
      return res.status(503).json({
        success: false,
        configured: false,
        message: banksResult.message
      });
    }

    // Never trust an unverified client-supplied accountName: verify HMAC proof OR re-resolve directly via Paystack
    let verifiedAccountName = '';
    const proofValid = clientAccountName && paystackService.verifyBankVerificationProof({
      artistId: artist.id,
      bankCode,
      accountNumber,
      accountName: clientAccountName,
      token: verificationToken
    });

    if (proofValid) {
      verifiedAccountName = clientAccountName;
    } else {
      const resolveRes = await paystackService.resolveBankAccount({ accountNumber, bankCode });
      if (!resolveRes.ok) {
        const status = !resolveRes.configured ? 503 : (resolveRes.code === 'PAYSTACK_NETWORK_ERROR' ? 502 : 400);
        return res.status(status).json({
          success: false,
          configured: Boolean(resolveRes.configured),
          code: resolveRes.code,
          message: resolveRes.message || 'Bank account could not be verified with Paystack. Saving blocked.'
        });
      }
      verifiedAccountName = resolveRes.data.accountName;
    }

    const existingWallet = await ledgerStore.ensureArtistWallet(artist.id, req.user.id);
    const sameBankDetails = Boolean(
      existingWallet?.bankAccount &&
      existingWallet.bankAccount.bankCode === bankCode &&
      existingWallet.bankAccount.accountNumber === accountNumber &&
      existingWallet.bankAccount.recipientCode
    );

    let recipientCode = sameBankDetails ? existingWallet.bankAccount.recipientCode : '';
    if (!recipientCode) {
      const recipientRes = await paystackService.createTransferRecipient({
        name: verifiedAccountName,
        accountNumber,
        bankCode
      });
      if (!recipientRes.ok) {
        const status = !recipientRes.configured ? 503 : (recipientRes.code === 'PAYSTACK_NETWORK_ERROR' ? 502 : 400);
        return res.status(status).json({
          success: false,
          configured: Boolean(recipientRes.configured),
          code: recipientRes.code,
          message: recipientRes.message || 'Unable to register Paystack transfer recipient for this bank account.'
        });
      }
      recipientCode = recipientRes.data.recipientCode;
    }

    const verifiedAt = new Date().toISOString();
    const maskedNumber = ledgerStore.maskAccountNumber(accountNumber);

    const updatedWallet = await ledgerStore.mutateArtistWallet(
      artist.id,
      (w) => {
        w.bankAccount = {
          bankName: canonicalBankName,
          bankCode,
          accountNumber,
          accountNumberMasked: maskedNumber,
          accountName: verifiedAccountName,
          recipientCode,
          verificationStatus: 'Verified',
          verifiedAt
        };
        w.bankVerificationStatus = 'Verified';
        w.verifiedAt = verifiedAt;
        w.bankVerificationNote = `Verified via Paystack on ${new Date(verifiedAt).toLocaleDateString()} · Transfer recipient active.`;
        return w;
      },
      { artistUserId: req.user.id, artistName: artist.artist_name || artist.account_name }
    );

    await ledgerStore.appendAuditLog({
      action: 'artist_bank_verified_and_saved',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: {
        bankName: canonicalBankName,
        bankCode,
        accountLast4: accountNumber.slice(-4),
        recipientCode,
        reusedRecipient: sameBankDetails
      }
    });

    res.status(200).json({
      success: true,
      message: 'Verified bank details saved and Paystack transfer recipient linked.',
      wallet: ledgerStore.sanitizeWalletForResponse(updatedWallet, { includeRecipient: true })
    });
  } catch (error) {
    console.error('Save verified bank account error:', error);
    res.status(500).json({ success: false, message: 'Error saving verified bank account' });
  }
};

// @desc    Artist requests withdrawal strictly from Available Balance via Paystack Transfers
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

    const wallet = await ledgerStore.ensureArtistWallet(artist.id, req.user.id);
    if (!wallet.bankAccount?.accountNumber || !wallet.bankAccount?.bankCode) {
      return res.status(400).json({
        success: false,
        message: 'Register and verify your Nigerian bank account before requesting a withdrawal'
      });
    }

    if (wallet.bankVerificationStatus !== 'Verified' || !wallet.bankAccount.recipientCode) {
      return res.status(400).json({
        success: false,
        message: 'Complete Paystack bank verification and save your details before requesting a withdrawal'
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

    // Atomically reserve funds BEFORE calling Paystack so concurrent requests cannot overspend
    await ledgerStore.mutateArtistWallet(artist.id, (w) => {
      if (amountNgn > w.availableBalance) {
        throw new Error('INSUFFICIENT_AVAILABLE_BALANCE');
      }
      w.availableBalance -= amountNgn;
      w.pendingWithdrawalBalance = (w.pendingWithdrawalBalance || 0) + amountNgn;
      return w;
    });
    reserved = true;

    const transferRes = await paystackService.initiateTransfer({
      amountNgn,
      recipientCode: wallet.bankAccount.recipientCode,
      reference: withdrawalRef,
      reason: `Artreva artist payout (${artist.artist_name || artist.account_name || artist.id})`
    });

    if (!transferRes.ok) {
      // Revert reservation cleanly
      await ledgerStore.mutateArtistWallet(artist.id, (w) => {
        w.pendingWithdrawalBalance = Math.max(0, (w.pendingWithdrawalBalance || 0) - amountNgn);
        w.availableBalance += amountNgn;
        return w;
      });
      reserved = false;

      await ledgerStore.appendAuditLog({
        action: 'withdrawal_transfer_rejected',
        actorId: req.user.id,
        actorRole: 'artist',
        artistId: artist.id,
        reference: withdrawalRef,
        amountNgn,
        details: { code: transferRes.code, message: transferRes.message }
      });

      return res.status(transferRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(transferRes.configured),
        code: transferRes.code,
        message: transferRes.message
      });
    }

    const paystackStatus = String(transferRes.data?.status || 'pending').toLowerCase();
    // Never mark Successful on initiation — wait for Paystack transfer.success webhook or verifyTransfer confirmation
    const initialStatus = paystackStatus === 'otp' || paystackStatus === 'pending'
      ? 'Pending'
      : 'Processing';

    const withdrawalRecord = {
      id: crypto.randomUUID(),
      reference: withdrawalRef,
      artistId: String(artist.id),
      artistUserId: req.user.id,
      artistName: artist.artist_name || artist.account_name || 'Artist',
      amountNgn,
      currency: 'NGN',
      recipientCode: wallet.bankAccount.recipientCode,
      transferCode: transferRes.data?.transferCode || '',
      paystackTransferId: transferRes.data?.id || null,
      paystackRawStatus: paystackStatus,
      bankAccount: {
        bankName: wallet.bankAccount.bankName,
        bankCode: wallet.bankAccount.bankCode,
        accountNumberMasked: wallet.bankAccount.accountNumberMasked || ledgerStore.maskAccountNumber(wallet.bankAccount.accountNumber),
        accountName: wallet.bankAccount.accountName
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
        label: `Withdrawal Initiated (${w.bankAccount.bankName})`,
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
      action: 'withdrawal_initiated',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      reference: withdrawalRef,
      amountNgn,
      details: {
        recipientCode: wallet.bankAccount.recipientCode,
        transferCode: withdrawalRecord.transferCode,
        paystackStatus
      }
    });

    res.status(201).json({
      success: true,
      message: paystackStatus === 'otp'
        ? 'Withdrawal created on Paystack and awaiting Paystack transfer OTP/approval.'
        : 'Withdrawal initiated via Paystack. Status will update to Successful once Paystack confirms the transfer.',
      withdrawal: withdrawalRecord,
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

// @desc    Artist checks live Paystack transfer status for a pending/processing withdrawal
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

    const psStatus = String(verifyRes.data?.status || '').toLowerCase();
    if (psStatus === 'success') {
      const settled = await settlePaystackTransfer(target.reference, 'Successful', verifyRes.data, `artist:${req.user.id}`);
      return res.status(200).json({
        success: true,
        message: 'Paystack confirmed transfer completion.',
        withdrawal: settled.withdrawal
      });
    }
    if (psStatus === 'failed' || psStatus === 'reversed') {
      const settled = await settlePaystackTransfer(target.reference, 'Failed', verifyRes.data, `artist:${req.user.id}`);
      return res.status(200).json({
        success: true,
        message: 'Transfer failed on Paystack. Funds were returned to Available Balance.',
        withdrawal: settled.withdrawal
      });
    }

    return res.status(200).json({
      success: true,
      message: `Paystack transfer status is currently "${psStatus || 'pending'}".`,
      withdrawal: target
    });
  } catch (error) {
    console.error('Verify artist withdrawal error:', error);
    res.status(500).json({ success: false, message: 'Unable to check transfer status with Paystack' });
  }
};

// ==================== ADMIN FINANCIAL CONTROLS ====================

// @desc    Admin financial overview across payments, settlements, wallets, withdrawals, disputes
// @route   GET /api/admin/finances/overview
// @access  Private (Admin)
exports.getAdminFinancialOverview = async (_req, res) => {
  try {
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
      { data: dbCommissions }
    ] = await Promise.all([
      ledgerStore.getSettings(),
      ledgerStore.getAllPayments(),
      ledgerStore.getAllEscrows(),
      ledgerStore.getAllWallets(),
      ledgerStore.getAllWithdrawals(),
      ledgerStore.getAllDisputes(),
      ledgerStore.getAuditLogs(200),
      ledgerStore.getAllOrderLedgers(),
      readJson(COMMISSIONS_KEY, { items: [] }),
      supabaseAdmin.from('commissions').select('*').order('created_at', { ascending: false })
    ]);

    const rawWallets = Object.values(walletsMap || {});
    const sanitizedWallets = rawWallets.map(w => ledgerStore.sanitizeWalletForResponse(w, { includeRecipient: true }));

    const mergedOrderMap = new Map();
    for (const c of (dbCommissions || [])) mergedOrderMap.set(String(c.id), c);
    for (const c of (Array.isArray(storeCommissions?.items) ? storeCommissions.items : [])) {
      mergedOrderMap.set(String(c.id), { ...(mergedOrderMap.get(String(c.id)) || {}), ...c });
    }
    const commissions = Array.from(mergedOrderMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );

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
      totalArtrevaCommissionsNgn: settlements
        .filter(isClearedSettlement)
        .reduce((sum, e) => sum + Number(e.commissionAmountNgn || 0), 0),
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

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      summary,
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
    });
  } catch (error) {
    console.error('Admin financial overview error:', error);
    res.status(500).json({ success: false, message: 'Error loading financial overview' });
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
