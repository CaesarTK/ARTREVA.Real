const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const escrowProvider = require('../services/escrowProvider');
const ledgerStore = require('../utils/ledgerStore');

const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { _helpers: msgHelpers } = require('./messageController');

const COMMISSIONS_KEY = 'commissions/all.json';

function parsePositiveNgn(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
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
      body: `${commission.artist_name} sent a quotation of ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}). Open Orders to accept and pay full price upfront into escrow.`,
      commissionId: orderId,
      amountNgn: parsedAmount,
      created_at: new Date().toISOString()
    });

    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: commission.client_id,
      content: `Official Quotation Sent: ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}).${cleanScope ? ` Scope: ${cleanScope}` : ''} Open your Orders page to accept this quotation and pay the full agreed price upfront into escrow.`,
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
      body: `${commission.artist_name} sent an official quotation of ₦${parsedAmount.toLocaleString()} (${cleanTurnaround}). Open Orders to accept and complete full upfront escrow payment.`,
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

// @desc    Customer accepts the artist's quotation before making full upfront payment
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
      orderStage: 'Quotation Accepted - Awaiting Full Upfront Payment',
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
      message: 'Quotation accepted. Proceed to pay the full agreed price upfront into escrow.',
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

// ==================== CUSTOMER FULL UPFRONT CHECKOUT ====================

// @desc    Initialize full upfront escrow payment after customer accepts quotation
// @route   POST /api/payments/checkout
// @access  Private (Client owning the order)
exports.initializeEscrowCheckout = async (req, res) => {
  try {
    const { orderId, amountNgn, idempotencyKey } = req.body || {};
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
        message: `Partial or altered payments are not allowed. Full upfront payment required: ₦${agreedAmount.toLocaleString()}.`
      });
    }

    if (orderLedger.paymentStatus === 'confirmed') {
      return res.status(409).json({
        success: false,
        message: 'Duplicate payment blocked: this order is already Payment Confirmed.'
      });
    }

    const settings = await ledgerStore.getSettings();
    const cleanIdem = String(idempotencyKey || `order_${orderId}_${agreedAmount}`).trim();

    // Prevent duplicate pending checkout with identical idempotency key
    const existingPayments = await ledgerStore.getAllPayments();
    const existingPending = existingPayments.find(
      p => p.orderId === String(orderId) && (p.status === 'confirmed' || (p.idempotencyKey === cleanIdem && p.status === 'awaiting_provider_confirmation'))
    );
    if (existingPending && existingPending.status === 'confirmed') {
      return res.status(409).json({
        success: false,
        message: 'Payment already confirmed for this order'
      });
    }

    const paymentRef = existingPending?.reference || ledgerStore.generateReference('PAY');
    const escrowRef = existingPending?.escrowReference || ledgerStore.generateReference('ESC');

    const providerResult = await escrowProvider.createEscrowHoldIntent({
      reference: paymentRef,
      orderId: String(orderId),
      clientId: req.user.id,
      clientEmail: req.user.email || commission.client_email || '',
      artistId: commission.artist_id,
      amountNgn: agreedAmount,
      commissionRatePercent: settings.commissionRatePercent,
      callbackUrl: `${process.env.FRONTEND_URL || ''}/orders.html?paymentRef=${encodeURIComponent(paymentRef)}`
    });

    if (!providerResult.ok) {
      await ledgerStore.appendAuditLog({
        action: 'checkout_blocked_provider_unconfigured',
        actorId: req.user.id,
        actorRole: 'client',
        orderId: String(orderId),
        artistId: commission.artist_id,
        clientId: req.user.id,
        reference: paymentRef,
        amountNgn: agreedAmount,
        details: {
          code: providerResult.code,
          missingEnvVars: providerResult.providerStatus?.missingEnvVars || []
        }
      });

      return res.status(providerResult.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(providerResult.configured),
        code: providerResult.code || 'ESCROW_PROVIDER_ERROR',
        message: providerResult.message,
        providerStatus: escrowProvider.getProviderStatus(),
        checkoutSummary: {
          orderId: String(orderId),
          agreedAmountNgn: agreedAmount,
          partialPaymentAllowed: false,
          commissionPercentOnRelease: settings.commissionRatePercent
        }
      });
    }

    if (!existingPending) {
      await ledgerStore.mutatePayments(async (payments) => {
        payments.unshift({
          id: crypto.randomUUID(),
          reference: paymentRef,
          escrowReference: escrowRef,
          idempotencyKey: cleanIdem,
          orderId: String(orderId),
          clientId: req.user.id,
          clientName: commission.client_name,
          artistId: commission.artist_id,
          artistUserId: commission.artist_user_id,
          artistName: commission.artist_name,
          amountNgn: agreedAmount,
          currency: 'NGN',
          paymentType: 'full_upfront',
          providerName: escrowProvider.getProviderStatus().providerName,
          providerCheckoutUrl: providerResult.data?.checkout_url || providerResult.data?.authorization_url || null,
          status: 'awaiting_provider_confirmation',
          createdAt: new Date().toISOString()
        });
      });

      await ledgerStore.mutateEscrows(async (escrows) => {
        escrows.unshift({
          id: crypto.randomUUID(),
          reference: escrowRef,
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
        });
      });

      await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
        ...prev,
        paymentReference: paymentRef,
        escrowReference: escrowRef,
        paymentStatus: 'pending',
        orderStage: 'Payment Initiated - Awaiting Escrow Confirmation'
      }));

      await ledgerStore.appendAuditLog({
        action: 'escrow_checkout_initialized',
        actorId: req.user.id,
        actorRole: 'client',
        orderId: String(orderId),
        artistId: commission.artist_id,
        clientId: req.user.id,
        reference: paymentRef,
        amountNgn: agreedAmount
      });
    }

    res.status(200).json({
      success: true,
      message: 'Escrow checkout initialized. Funds will be held by the escrow provider once confirmed.',
      paymentReference: paymentRef,
      escrowReference: escrowRef,
      amountNgn: agreedAmount,
      checkoutUrl: providerResult.data?.checkout_url || providerResult.data?.authorization_url || null,
      providerData: providerResult.data || {}
    });
  } catch (error) {
    console.error('Initialize escrow checkout error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to initialize escrow payment'
    });
  }
};

// ==================== VERIFIED ESCROW PROVIDER WEBHOOK ====================

// @desc    Handle verified server-to-server webhook events from the escrow provider
// @route   POST /api/payments/webhook
// @access  Public (Protected strictly by HMAC-SHA256 signature verification)
exports.handleEscrowWebhook = async (req, res) => {
  try {
    const signature =
      req.headers['x-escrow-signature'] ||
      req.headers['x-webhook-signature'] ||
      req.headers['x-signature'] ||
      '';

    const sigCheck = escrowProvider.verifyWebhookSignature(req.rawBody, signature);
    if (!sigCheck.valid) {
      await ledgerStore.appendAuditLog({
        action: 'webhook_signature_rejected',
        actorId: 'webhook',
        actorRole: 'provider',
        details: { reason: sigCheck.reason }
      });
      return res.status(401).json({
        success: false,
        message: sigCheck.reason || 'Invalid webhook signature'
      });
    }

    const payload = req.body || {};
    const eventType = String(payload.event || payload.type || '').trim().toLowerCase();
    const eventData = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    const reference = String(eventData.reference || eventData.payment_reference || '').trim();
    const escrowReference = String(eventData.escrow_reference || '').trim();
    const withdrawalReference = String(eventData.withdrawal_reference || eventData.reference || '').trim();

    if (!eventType) {
      return res.status(400).json({ success: false, message: 'Missing webhook event type' });
    }

    // 1. PAYMENT CONFIRMED & HELD IN ESCROW
    if (eventType === 'payment.confirmed' || eventType === 'escrow.held') {
      let targetPayment = null;
      let alreadyConfirmed = false;

      await ledgerStore.mutatePayments(async (payments) => {
        const idx = payments.findIndex(p => p.reference === reference || (escrowReference && p.escrowReference === escrowReference));
        if (idx === -1) return;
        const p = payments[idx];
        if (p.status === 'confirmed') {
          alreadyConfirmed = true;
          targetPayment = p;
          return;
        }
        const paidAmount = Number(eventData.amount ?? eventData.amount_ngn ?? p.amountNgn);
        if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== Math.round(p.amountNgn)) {
          throw new Error('AMOUNT_MISMATCH');
        }
        payments[idx] = {
          ...p,
          status: 'confirmed',
          providerTransactionId: eventData.provider_transaction_id || eventData.id || null,
          confirmedAt: new Date().toISOString()
        };
        targetPayment = payments[idx];
      });

      if (!targetPayment) {
        return res.status(404).json({ success: false, message: 'Payment record not found' });
      }
      if (alreadyConfirmed) {
        return res.status(200).json({ success: true, duplicate: true, message: 'Already processed' });
      }

      await ledgerStore.mutateEscrows(async (escrows) => {
        const idx = escrows.findIndex(e => e.paymentReference === targetPayment.reference || e.orderId === targetPayment.orderId);
        if (idx !== -1) {
          escrows[idx] = {
            ...escrows[idx],
            status: 'held',
            heldAt: new Date().toISOString()
          };
        }
      });

      await ledgerStore.upsertOrderLedger(targetPayment.orderId, (prev) => ({
        ...prev,
        paymentStatus: 'confirmed',
        escrowStatus: 'held',
        orderStage: 'Payment Confirmed',
        paymentConfirmedAt: new Date().toISOString()
      }));

      await syncCommissionRecord(
        targetPayment.orderId,
        { status: 'in-progress', payment_status: 'paid' },
        { status: 'in-progress', payment_status: 'paid' }
      );

      // Immediately credit Artist Wallet Pending Earnings (never withdrawable until release confirmed)
      await ledgerStore.mutateArtistWallet(
        targetPayment.artistId,
        (wallet) => {
          const alreadyCredited = wallet.transactions.some(
            t => t.reference === targetPayment.reference && t.type === 'escrow_pending_credit'
          );
          if (alreadyCredited) return wallet;
          wallet.pendingEarnings += targetPayment.amountNgn;
          wallet.transactions.unshift({
            id: crypto.randomUUID(),
            reference: targetPayment.reference,
            orderId: targetPayment.orderId,
            type: 'escrow_pending_credit',
            label: `Escrow Payment Held (${targetPayment.clientName || 'Customer'})`,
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
        action: 'payment_confirmed_in_escrow',
        actorId: 'escrow_provider',
        actorRole: 'provider',
        orderId: targetPayment.orderId,
        artistId: targetPayment.artistId,
        clientId: targetPayment.clientId,
        reference: targetPayment.reference,
        amountNgn: targetPayment.amountNgn
      });

      return res.status(200).json({ success: true, message: 'Payment confirmed and artist pending earnings credited' });
    }

    // 2. ESCROW RELEASE CONFIRMED -> DEDUCT COMMISSION -> CREDIT AVAILABLE BALANCE
    if (eventType === 'escrow.released') {
      let targetEscrow = null;
      let alreadyReleased = false;
      const settings = await ledgerStore.getSettings();

      await ledgerStore.mutateEscrows(async (escrows) => {
        const idx = escrows.findIndex(
          e => (escrowReference && e.reference === escrowReference) ||
               (reference && e.paymentReference === reference) ||
               (eventData.order_id && e.orderId === String(eventData.order_id))
        );
        if (idx === -1) return;
        const esc = escrows[idx];
        if (esc.status === 'released') {
          alreadyReleased = true;
          targetEscrow = esc;
          return;
        }
        if (esc.status === 'on_hold_dispute') {
          throw new Error('ESCROW_ON_HOLD_DISPUTE');
        }

        const gross = Number(esc.grossAmountNgn);
        const ratePercent = Number(esc.lockedCommissionRatePercent ?? settings.commissionRatePercent);
        const commissionAmount = Math.round((gross * ratePercent) / 100);
        const artistNet = gross - commissionAmount;

        escrows[idx] = {
          ...esc,
          status: 'released',
          commissionRatePercent: ratePercent,
          commissionAmountNgn: commissionAmount,
          artistNetAmountNgn: artistNet,
          releasedAt: new Date().toISOString()
        };
        targetEscrow = escrows[idx];
      });

      if (!targetEscrow) {
        return res.status(404).json({ success: false, message: 'Escrow record not found' });
      }
      if (alreadyReleased) {
        return res.status(200).json({ success: true, duplicate: true, message: 'Escrow already released' });
      }

      await ledgerStore.upsertOrderLedger(targetEscrow.orderId, (prev) => ({
        ...prev,
        escrowStatus: 'released',
        orderStage: 'Funds Released & Completed',
        commissionRatePercent: targetEscrow.commissionRatePercent,
        commissionAmountNgn: targetEscrow.commissionAmountNgn,
        artistNetAmountNgn: targetEscrow.artistNetAmountNgn,
        releasedAt: targetEscrow.releasedAt
      }));

      await ledgerStore.mutateArtistWallet(
        targetEscrow.artistId,
        (wallet) => {
          const alreadyMoved = wallet.transactions.some(
            t => t.reference === targetEscrow.reference && t.type === 'escrow_release_credit'
          );
          if (alreadyMoved) return wallet;

          wallet.pendingEarnings = Math.max(0, wallet.pendingEarnings - targetEscrow.grossAmountNgn);
          wallet.availableBalance += targetEscrow.artistNetAmountNgn;
          wallet.totalEarnings += targetEscrow.artistNetAmountNgn;
          wallet.transactions.unshift({
            id: crypto.randomUUID(),
            reference: targetEscrow.reference,
            orderId: targetEscrow.orderId,
            type: 'escrow_release_credit',
            label: `Escrow Released (${targetEscrow.commissionRatePercent}% Artreva commission deducted)`,
            grossAmountNgn: targetEscrow.grossAmountNgn,
            commissionRatePercent: targetEscrow.commissionRatePercent,
            commissionAmountNgn: targetEscrow.commissionAmountNgn,
            netAmountNgn: targetEscrow.artistNetAmountNgn,
            status: 'Available',
            createdAt: new Date().toISOString()
          });
          return wallet;
        },
        { artistUserId: targetEscrow.artistUserId }
      );

      await ledgerStore.appendAuditLog({
        action: 'escrow_release_confirmed',
        actorId: 'escrow_provider',
        actorRole: 'provider',
        orderId: targetEscrow.orderId,
        artistId: targetEscrow.artistId,
        clientId: targetEscrow.clientId,
        reference: targetEscrow.reference,
        amountNgn: targetEscrow.artistNetAmountNgn,
        details: {
          grossAmountNgn: targetEscrow.grossAmountNgn,
          commissionRatePercent: targetEscrow.commissionRatePercent,
          commissionAmountNgn: targetEscrow.commissionAmountNgn
        }
      });

      return res.status(200).json({ success: true, message: 'Escrow release confirmed and artist balance updated' });
    }

    // 3. ESCROW REFUND CONFIRMED -> REVERSE PENDING EARNINGS
    if (eventType === 'escrow.refunded') {
      let targetEscrow = null;
      let alreadyRefunded = false;

      await ledgerStore.mutateEscrows(async (escrows) => {
        const idx = escrows.findIndex(
          e => (escrowReference && e.reference === escrowReference) ||
               (reference && e.paymentReference === reference) ||
               (eventData.order_id && e.orderId === String(eventData.order_id))
        );
        if (idx === -1) return;
        const esc = escrows[idx];
        if (esc.status === 'refunded') {
          alreadyRefunded = true;
          targetEscrow = esc;
          return;
        }
        escrows[idx] = {
          ...esc,
          status: 'refunded',
          refundedAt: new Date().toISOString()
        };
        targetEscrow = escrows[idx];
      });

      if (!targetEscrow) {
        return res.status(404).json({ success: false, message: 'Escrow record not found' });
      }
      if (alreadyRefunded) {
        return res.status(200).json({ success: true, duplicate: true, message: 'Already refunded' });
      }

      await ledgerStore.upsertOrderLedger(targetEscrow.orderId, (prev) => ({
        ...prev,
        escrowStatus: 'refunded',
        orderStage: 'Refunded to Customer',
        refundedAt: targetEscrow.refundedAt
      }));

      await ledgerStore.mutateArtistWallet(targetEscrow.artistId, (wallet) => {
        const dup = wallet.transactions.some(t => t.reference === targetEscrow.reference && t.type === 'escrow_refund_reversal');
        if (dup) return wallet;
        wallet.pendingEarnings = Math.max(0, wallet.pendingEarnings - targetEscrow.grossAmountNgn);
        wallet.transactions.unshift({
          id: crypto.randomUUID(),
          reference: targetEscrow.reference,
          orderId: targetEscrow.orderId,
          type: 'escrow_refund_reversal',
          label: 'Escrow Refunded to Customer (Dispute Resolution)',
          grossAmountNgn: targetEscrow.grossAmountNgn,
          commissionAmountNgn: 0,
          netAmountNgn: 0,
          status: 'Refunded',
          createdAt: new Date().toISOString()
        });
        return wallet;
      });

      await ledgerStore.appendAuditLog({
        action: 'escrow_refund_confirmed',
        actorId: 'escrow_provider',
        actorRole: 'provider',
        orderId: targetEscrow.orderId,
        artistId: targetEscrow.artistId,
        clientId: targetEscrow.clientId,
        reference: targetEscrow.reference,
        amountNgn: targetEscrow.grossAmountNgn
      });

      return res.status(200).json({ success: true, message: 'Escrow refund confirmed' });
    }

    // 4. PAYOUT / WITHDRAWAL STATUS EVENTS
    if (eventType === 'payout.processing' || eventType === 'payout.succeeded' || eventType === 'payout.failed') {
      let updatedWithdrawal = null;
      let transitionNeeded = false;
      const nextStatus = eventType === 'payout.succeeded'
        ? 'Successful'
        : eventType === 'payout.failed'
          ? 'Failed'
          : 'Processing';

      await ledgerStore.mutateWithdrawals(async (withdrawals) => {
        const idx = withdrawals.findIndex(w => w.reference === withdrawalReference);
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
          providerTransferId: eventData.provider_transfer_id || w.providerTransferId || null,
          failureReason: eventData.reason || eventData.failure_reason || w.failureReason || '',
          completedAt: (nextStatus === 'Successful' || nextStatus === 'Failed') ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString()
        };
        updatedWithdrawal = withdrawals[idx];
      });

      if (!updatedWithdrawal) {
        return res.status(404).json({ success: false, message: 'Withdrawal record not found' });
      }

      if (transitionNeeded && (nextStatus === 'Successful' || nextStatus === 'Failed')) {
        await ledgerStore.mutateArtistWallet(updatedWithdrawal.artistId, (wallet) => {
          const alreadySettled = wallet.transactions.some(
            t => t.reference === updatedWithdrawal.reference && (t.type === 'withdrawal_completed' || t.type === 'withdrawal_failed_refund')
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
              label: `Withdrawal Failed — Funds Returned to Available Balance`,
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
          action: nextStatus === 'Successful' ? 'withdrawal_succeeded' : 'withdrawal_failed',
          actorId: 'escrow_provider',
          actorRole: 'provider',
          artistId: updatedWithdrawal.artistId,
          reference: updatedWithdrawal.reference,
          amountNgn: updatedWithdrawal.amountNgn,
          details: { failureReason: updatedWithdrawal.failureReason || '' }
        });
      }

      return res.status(200).json({ success: true, message: `Withdrawal status updated to ${nextStatus}` });
    }

    return res.status(200).json({ success: true, ignored: true, message: `Unhandled event type ${eventType}` });
  } catch (error) {
    if (error.message === 'AMOUNT_MISMATCH') {
      return res.status(400).json({ success: false, message: 'Payment amount does not match agreed escrow amount' });
    }
    if (error.message === 'ESCROW_ON_HOLD_DISPUTE') {
      return res.status(409).json({ success: false, message: 'Escrow release blocked while dispute is open' });
    }
    console.error('Escrow webhook error:', error);
    return res.status(500).json({ success: false, message: 'Webhook processing error' });
  }
};

// ==================== DELIVERY, SATISFACTION & DISPUTES ====================

// @desc    Artist marks paid order as completed and submits delivery confirmation
// @route   POST /api/commissions/:id/deliver
// @access  Private (Artist owning order)
exports.markOrderDelivered = async (req, res) => {
  try {
    const orderId = req.params.id;
    const { deliveryNote, proofUrl } = req.body || {};
    const commission = await getOrderAndParticipants(orderId);

    if (!commission || commission.artist_user_id !== req.user.id) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Artwork delivery can only be confirmed after full upfront payment is confirmed in escrow'
      });
    }

    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({
        success: false,
        message: 'Order has an open dispute'
      });
    }

    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      orderStage: 'Delivered - Awaiting Customer Confirmation',
      delivery: {
        deliveredByUserId: req.user.id,
        deliveredAt: new Date().toISOString(),
        deliveryNote: String(deliveryNote || 'Artwork completed and delivered').trim().slice(0, 1000),
        proofUrl: String(proofUrl || '').trim().slice(0, 500)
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
      content: `${commission.artist_name} marked your order as Completed & Delivered. Please inspect the work and confirm satisfaction on your Orders page to initiate escrow release.`,
      meta: { type: 'commission_delivery', commissionId: orderId }
    }).catch(() => {});

    await supabaseAdmin.from('messages').insert({
      recipient_id: commission.client_id,
      recipient_name: commission.client_name,
      sender_id: req.user.id,
      sender_name: commission.artist_name,
      type: 'commission_delivery',
      title: 'Artwork Completed & Delivered',
      body: `${commission.artist_name} marked your order as completed and delivered. Please inspect the work and confirm satisfaction on your Orders page to initiate escrow release.`,
      metadata: { commissionId: orderId },
      is_read: false
    });

    res.status(200).json({
      success: true,
      message: 'Delivery confirmation recorded. Waiting for customer satisfaction confirmation.',
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Mark delivered error:', error);
    res.status(500).json({ success: false, message: 'Error recording delivery confirmation' });
  }
};

// @desc    Customer confirms receipt and satisfaction -> Artreva initiates escrow release request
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
      return res.status(400).json({ success: false, message: 'Payment must be confirmed in escrow first' });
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
        message: 'Cannot release funds while an unresolved dispute is open'
      });
    }

    if (orderLedger.escrowStatus === 'released' || orderLedger.escrowStatus === 'refunded') {
      return res.status(400).json({
        success: false,
        message: `Escrow has already been ${orderLedger.escrowStatus}`
      });
    }

    const settings = await ledgerStore.getSettings();
    const escrows = await ledgerStore.getAllEscrows();
    const esc = escrows.find(e => e.orderId === String(orderId));
    if (!esc) {
      return res.status(404).json({ success: false, message: 'Escrow record not found' });
    }

    const grossAmountNgn = Number(esc.grossAmountNgn);
    const commissionRatePercent = Number(settings.commissionRatePercent);
    const commissionAmountNgn = Math.round((grossAmountNgn * commissionRatePercent) / 100);
    const artistNetAmountNgn = grossAmountNgn - commissionAmountNgn;

    // Lock commission rate on escrow record & call escrow provider release API
    await ledgerStore.mutateEscrows(async (list) => {
      const idx = list.findIndex(e => e.orderId === String(orderId));
      if (idx !== -1) {
        list[idx] = {
          ...list[idx],
          lockedCommissionRatePercent: commissionRatePercent,
          expectedCommissionAmountNgn: commissionAmountNgn,
          expectedArtistNetAmountNgn: artistNetAmountNgn,
          releaseRequestedAt: new Date().toISOString()
        };
      }
    });

    const releaseRes = await escrowProvider.initiateEscrowRelease({
      escrowReference: esc.reference,
      paymentReference: esc.paymentReference,
      orderId: String(orderId),
      artistId: commission.artist_id,
      grossAmountNgn,
      commissionAmountNgn,
      artistNetAmountNgn
    });

    // IMPORTANT: Even after customer confirmation, funds NEVER become Available Balance until provider webhook confirms release
    const updatedLedger = await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      customerConfirmedAt: new Date().toISOString(),
      escrowStatus: releaseRes.ok ? 'release_requested' : prev.escrowStatus,
      orderStage: releaseRes.ok
        ? 'Satisfaction Confirmed - Release Initiated (Awaiting Provider Confirmation)'
        : 'Satisfaction Confirmed - Pending Escrow Provider Release'
    }));

    if (releaseRes.ok) {
      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === String(orderId));
        if (idx !== -1) list[idx].status = 'release_requested';
      });
    }

    await ledgerStore.appendAuditLog({
      action: releaseRes.ok ? 'escrow_release_initiated' : 'escrow_release_waiting_provider',
      actorId: req.user.id,
      actorRole: 'client',
      orderId,
      artistId: commission.artist_id,
      clientId: req.user.id,
      reference: esc.reference,
      amountNgn: artistNetAmountNgn,
      details: {
        providerConfigured: releaseRes.configured,
        providerOk: releaseRes.ok
      }
    });

    if (!releaseRes.ok) {
      return res.status(releaseRes.configured ? 502 : 202).json({
        success: releaseRes.configured ? false : true,
        providerConfigured: Boolean(releaseRes.configured),
        message: releaseRes.configured
          ? releaseRes.message
          : 'Satisfaction recorded. Funds remain in Pending Earnings until the configured escrow provider confirms release via verified webhook.',
        orderLedger: updatedLedger
      });
    }

    res.status(200).json({
      success: true,
      message: 'Receipt & satisfaction confirmed. Escrow release initiated; net earnings will move to Available Balance once the escrow provider confirms release.',
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Confirm delivery error:', error);
    res.status(500).json({ success: false, message: 'Error confirming delivery satisfaction' });
  }
};

// @desc    Customer or artist opens a payment dispute -> locks escrow on hold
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
        message: 'Disputes can only be raised on escrow-funded orders'
      });
    }

    if (orderLedger.escrowStatus === 'released' || orderLedger.escrowStatus === 'refunded') {
      return res.status(400).json({
        success: false,
        message: `Cannot raise a dispute after funds have been ${orderLedger.escrowStatus}`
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
      escrowStatus: 'on_hold_dispute',
      orderStage: 'Disputed - Escrow Funds On Hold'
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
      message: 'Dispute opened. Escrow funds remain strictly on hold until resolved by Artreva Admin.',
      dispute,
      orderLedger: updatedLedger
    });
  } catch (error) {
    console.error('Open dispute error:', error);
    res.status(500).json({ success: false, message: 'Error opening dispute' });
  }
};

// ==================== ARTIST WALLET & WITHDRAWALS ====================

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
      wallet,
      withdrawals,
      commissionRatePercent: settings.commissionRatePercent,
      providerStatus: escrowProvider.getProviderStatus()
    });
  } catch (error) {
    console.error('Get wallet error:', error);
    res.status(500).json({ success: false, message: 'Error loading earnings wallet' });
  }
};

// @desc    Add or update artist payout bank account details
// @route   PUT /api/wallet/bank-account
// @access  Private (Artist)
exports.updateBankAccount = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const bankName = String(req.body?.bankName || '').trim();
    const accountNumber = String(req.body?.accountNumber || '').trim();
    const accountName = String(req.body?.accountName || '').trim();
    const bankCode = String(req.body?.bankCode || '').trim();

    if (!bankName || !accountName || !/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid bank name, account holder name, and 10-digit account number'
      });
    }

    const wallet = await ledgerStore.mutateArtistWallet(
      artist.id,
      (w) => {
        w.bankAccount = { bankName, bankCode, accountNumber, accountName };
        w.bankVerificationStatus = 'Unverified';
        w.bankVerificationNote = 'Bank details saved. Complete verification before requesting withdrawals.';
        return w;
      },
      { artistUserId: req.user.id, artistName: artist.artist_name || artist.account_name }
    );

    await ledgerStore.appendAuditLog({
      action: 'artist_bank_account_updated',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      details: { bankName, accountLast4: accountNumber.slice(-4) }
    });

    res.status(200).json({
      success: true,
      message: 'Bank account details saved. Verification with the payment provider is required before withdrawal.',
      wallet
    });
  } catch (error) {
    console.error('Update bank account error:', error);
    res.status(500).json({ success: false, message: 'Error updating bank account' });
  }
};

// @desc    Verify artist bank account via configured payout provider
// @route   POST /api/wallet/bank-account/verify
// @access  Private (Artist)
exports.verifyBankAccount = async (req, res) => {
  try {
    const artist = await getArtistForUser(req.user.id);
    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({ success: false, message: 'Approved artist account required' });
    }

    const wallet = await ledgerStore.ensureArtistWallet(artist.id, req.user.id);
    if (!wallet?.bankAccount?.accountNumber) {
      return res.status(400).json({
        success: false,
        message: 'Save your bank account details before running verification'
      });
    }

    const verifyRes = await escrowProvider.verifyBankAccount(wallet.bankAccount);
    if (!verifyRes.ok) {
      const codeStatus = !verifyRes.configured ? 503 : (verifyRes.code === 'PROVIDER_NETWORK_ERROR' ? 502 : 400);
      return res.status(codeStatus).json({
        success: false,
        configured: Boolean(verifyRes.configured),
        code: verifyRes.code,
        message: verifyRes.message
      });
    }

    const updated = await ledgerStore.mutateArtistWallet(artist.id, (w) => {
      w.bankVerificationStatus = 'Verified';
      w.bankVerificationNote = `Verified by ${escrowProvider.getProviderStatus().providerName}`;
      if (verifyRes.data?.account_name) {
        w.bankAccount.accountName = verifyRes.data.account_name;
      }
      return w;
    });

    await ledgerStore.appendAuditLog({
      action: 'artist_bank_verified',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id
    });

    res.status(200).json({
      success: true,
      message: 'Bank account verified successfully',
      wallet: updated
    });
  } catch (error) {
    console.error('Verify bank account error:', error);
    res.status(500).json({ success: false, message: 'Error verifying bank account' });
  }
};

// @desc    Artist requests withdrawal strictly from Available Balance (never Pending Earnings)
// @route   POST /api/wallet/withdraw
// @access  Private (Artist)
exports.requestWithdrawal = async (req, res) => {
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
    if (!wallet.bankAccount?.accountNumber) {
      return res.status(400).json({
        success: false,
        message: 'Add your bank account details before requesting a withdrawal'
      });
    }

    if (wallet.bankVerificationStatus !== 'Verified') {
      return res.status(400).json({
        success: false,
        message: 'Complete bank account verification before requesting a withdrawal'
      });
    }

    if (amountNgn > wallet.availableBalance) {
      return res.status(400).json({
        success: false,
        message: `Insufficient Available Balance (₦${wallet.availableBalance.toLocaleString()}). Pending Earnings (₦${wallet.pendingEarnings.toLocaleString()}) cannot be withdrawn until released.`
      });
    }

    const withdrawalRef = ledgerStore.generateReference('WDR');
    const payoutRes = await escrowProvider.initiatePayout({
      withdrawalReference: withdrawalRef,
      artistId: artist.id,
      amountNgn,
      bankAccount: wallet.bankAccount
    });

    if (!payoutRes.ok) {
      return res.status(payoutRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(payoutRes.configured),
        code: payoutRes.code,
        message: payoutRes.message
      });
    }

    const withdrawalRecord = {
      id: crypto.randomUUID(),
      reference: withdrawalRef,
      artistId: String(artist.id),
      artistUserId: req.user.id,
      artistName: artist.artist_name || artist.account_name || 'Artist',
      amountNgn,
      currency: 'NGN',
      bankAccount: {
        bankName: wallet.bankAccount.bankName,
        accountNumberMasked: `******${wallet.bankAccount.accountNumber.slice(-4)}`,
        accountName: wallet.bankAccount.accountName
      },
      status: payoutRes.data?.status === 'processing' ? 'Processing' : 'Pending',
      providerTransferId: payoutRes.data?.transfer_id || payoutRes.data?.id || null,
      createdAt: new Date().toISOString()
    };

    // Reserve withdrawn funds atomically from availableBalance into pendingWithdrawalBalance
    const updatedWallet = await ledgerStore.mutateArtistWallet(artist.id, (w) => {
      if (amountNgn > w.availableBalance) {
        throw new Error('INSUFFICIENT_AVAILABLE_BALANCE');
      }
      w.availableBalance -= amountNgn;
      w.pendingWithdrawalBalance = (w.pendingWithdrawalBalance || 0) + amountNgn;
      w.transactions.unshift({
        id: crypto.randomUUID(),
        reference: withdrawalRef,
        type: 'withdrawal_requested',
        label: `Withdrawal Requested (${w.bankAccount.bankName})`,
        grossAmountNgn: amountNgn,
        commissionAmountNgn: 0,
        netAmountNgn: amountNgn,
        status: withdrawalRecord.status,
        createdAt: new Date().toISOString()
      });
      return w;
    });

    await ledgerStore.mutateWithdrawals(async (list) => {
      list.unshift(withdrawalRecord);
    });

    await ledgerStore.appendAuditLog({
      action: 'withdrawal_requested',
      actorId: req.user.id,
      actorRole: 'artist',
      artistId: artist.id,
      reference: withdrawalRef,
      amountNgn
    });

    res.status(201).json({
      success: true,
      message: 'Withdrawal request submitted to payout provider.',
      withdrawal: withdrawalRecord,
      wallet: updatedWallet
    });
  } catch (error) {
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

// ==================== ADMIN FINANCIAL CONTROLS ====================

// @desc    Admin financial overview across all payments, escrows, wallets, commissions, withdrawals, disputes
// @route   GET /api/admin/finances/overview
// @access  Private (Admin)
exports.getAdminFinancialOverview = async (req, res) => {
  try {
    const [
      settings,
      payments,
      escrows,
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

    const wallets = Object.values(walletsMap || {});
    const mergedOrderMap = new Map();
    for (const c of (dbCommissions || [])) mergedOrderMap.set(String(c.id), c);
    for (const c of (Array.isArray(storeCommissions?.items) ? storeCommissions.items : [])) {
      mergedOrderMap.set(String(c.id), { ...(mergedOrderMap.get(String(c.id)) || {}), ...c });
    }
    const commissions = Array.from(mergedOrderMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );

    const summary = {
      totalGrossPaymentsNgn: payments
        .filter(p => p.status === 'confirmed')
        .reduce((sum, p) => sum + Number(p.amountNgn || 0), 0),
      totalHeldInEscrowNgn: escrows
        .filter(e => e.status === 'held' || e.status === 'release_requested' || e.status === 'on_hold_dispute')
        .reduce((sum, e) => sum + Number(e.grossAmountNgn || 0), 0),
      totalReleasedNetToArtistsNgn: escrows
        .filter(e => e.status === 'released')
        .reduce((sum, e) => sum + Number(e.artistNetAmountNgn || 0), 0),
      totalArtrevaCommissionsNgn: escrows
        .filter(e => e.status === 'released')
        .reduce((sum, e) => sum + Number(e.commissionAmountNgn || 0), 0),
      totalPendingArtistEarningsNgn: wallets.reduce((sum, w) => sum + Number(w.pendingEarnings || 0), 0),
      totalAvailableArtistBalancesNgn: wallets.reduce((sum, w) => sum + Number(w.availableBalance || 0), 0),
      totalWithdrawnNgn: wallets.reduce((sum, w) => sum + Number(w.totalWithdrawn || 0), 0),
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
      providerStatus: escrowProvider.getProviderStatus(),
      payments,
      escrows,
      wallets,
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

// @desc    Admin resolves a payment dispute (release to artist or refund to customer via provider)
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

    const escrows = await ledgerStore.getAllEscrows();
    const esc = escrows.find(e => e.orderId === targetDispute.orderId);
    const settings = await ledgerStore.getSettings();
    let providerAction = null;

    if (resolution === 'release_to_artist' && esc) {
      const rate = Number(esc.lockedCommissionRatePercent ?? settings.commissionRatePercent);
      const commissionAmt = Math.round((esc.grossAmountNgn * rate) / 100);
      const netAmt = esc.grossAmountNgn - commissionAmt;

      providerAction = await escrowProvider.initiateEscrowRelease({
        escrowReference: esc.reference,
        paymentReference: esc.paymentReference,
        orderId: targetDispute.orderId,
        artistId: targetDispute.artistId,
        grossAmountNgn: esc.grossAmountNgn,
        commissionAmountNgn: commissionAmt,
        artistNetAmountNgn: netAmt
      });

      if (!providerAction.ok) {
        return res.status(providerAction.configured ? 502 : 503).json({
          success: false,
          configured: Boolean(providerAction.configured),
          code: providerAction.code,
          message: providerAction.message
        });
      }

      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === targetDispute.orderId);
        if (idx !== -1) {
          list[idx].status = 'release_requested';
          list[idx].lockedCommissionRatePercent = rate;
        }
      });
    } else if (resolution === 'refund_to_customer' && esc) {
      providerAction = await escrowProvider.initiateRefund({
        escrowReference: esc.reference,
        paymentReference: esc.paymentReference,
        orderId: targetDispute.orderId,
        amountNgn: esc.grossAmountNgn,
        reason: String(resolutionNotes || targetDispute.reason).slice(0, 300)
      });

      if (!providerAction.ok) {
        return res.status(providerAction.configured ? 502 : 503).json({
          success: false,
          configured: Boolean(providerAction.configured),
          code: providerAction.code,
          message: providerAction.message
        });
      }

      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === targetDispute.orderId);
        if (idx !== -1) list[idx].status = 'refund_requested';
      });
    } else if (resolution === 'dismiss_continue' && esc) {
      await ledgerStore.mutateEscrows(async (list) => {
        const idx = list.findIndex(e => e.orderId === targetDispute.orderId);
        if (idx !== -1) list[idx].status = 'held';
      });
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
          resolvedByAdminId: req.admin?.id || req.user?.id,
          resolvedAt: new Date().toISOString()
        };
        resolvedRecord = list[idx];
      }
    });

    await ledgerStore.upsertOrderLedger(targetDispute.orderId, (prev) => ({
      ...prev,
      disputeStatus: 'resolved',
      escrowStatus: resolution === 'release_to_artist'
        ? 'release_requested'
        : resolution === 'refund_to_customer'
          ? 'refund_requested'
          : 'held',
      orderStage: resolution === 'release_to_artist'
        ? 'Dispute Resolved - Release Requested'
        : resolution === 'refund_to_customer'
          ? 'Dispute Resolved - Refund Requested'
          : 'Dispute Dismissed - Escrow Held'
    }));

    await ledgerStore.appendAuditLog({
      action: 'dispute_resolved',
      actorId: req.admin?.id || req.user?.id,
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

// @desc    Admin initiates/retries escrow release for a customer-confirmed order
// @route   POST /api/admin/finances/escrow/:orderId/release-request
// @access  Private (Admin)
exports.adminInitiateEscrowRelease = async (req, res) => {
  try {
    const orderId = String(req.params.orderId);
    const orderLedger = await ledgerStore.getOrderLedger(orderId);
    if (!orderLedger || orderLedger.paymentStatus !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Order does not have a confirmed escrow payment' });
    }
    if (!orderLedger.customerConfirmedAt) {
      return res.status(400).json({ success: false, message: 'Customer satisfaction confirmation is required before release' });
    }
    if (orderLedger.disputeStatus === 'open') {
      return res.status(409).json({ success: false, message: 'Resolve open dispute before releasing escrow' });
    }

    const escrows = await ledgerStore.getAllEscrows();
    const esc = escrows.find(e => e.orderId === orderId);
    if (!esc || esc.status === 'released' || esc.status === 'refunded') {
      return res.status(400).json({ success: false, message: 'Escrow is already finalized' });
    }

    const settings = await ledgerStore.getSettings();
    const rate = Number(esc.lockedCommissionRatePercent ?? settings.commissionRatePercent);
    const commissionAmt = Math.round((esc.grossAmountNgn * rate) / 100);
    const netAmt = esc.grossAmountNgn - commissionAmt;

    const releaseRes = await escrowProvider.initiateEscrowRelease({
      escrowReference: esc.reference,
      paymentReference: esc.paymentReference,
      orderId,
      artistId: esc.artistId,
      grossAmountNgn: esc.grossAmountNgn,
      commissionAmountNgn: commissionAmt,
      artistNetAmountNgn: netAmt
    });

    if (!releaseRes.ok) {
      return res.status(releaseRes.configured ? 502 : 503).json({
        success: false,
        configured: Boolean(releaseRes.configured),
        code: releaseRes.code,
        message: releaseRes.message
      });
    }

    await ledgerStore.mutateEscrows(async (list) => {
      const idx = list.findIndex(e => e.orderId === orderId);
      if (idx !== -1) {
        list[idx].status = 'release_requested';
        list[idx].lockedCommissionRatePercent = rate;
      }
    });

    await ledgerStore.upsertOrderLedger(orderId, (prev) => ({
      ...prev,
      escrowStatus: 'release_requested',
      orderStage: 'Release Requested - Awaiting Escrow Provider Confirmation'
    }));

    await ledgerStore.appendAuditLog({
      action: 'admin_escrow_release_requested',
      actorId: req.admin?.id || req.user?.id,
      actorRole: 'admin',
      orderId,
      artistId: esc.artistId,
      clientId: esc.clientId,
      reference: esc.reference,
      amountNgn: netAmt
    });

    res.status(200).json({
      success: true,
      message: 'Escrow release initiated with provider. Wallet updates once provider confirms via webhook.'
    });
  } catch (error) {
    console.error('Admin escrow release error:', error);
    res.status(500).json({ success: false, message: 'Error initiating escrow release' });
  }
};

// @desc    Public provider integration status check (no secrets exposed)
// @route   GET /api/payments/provider-status
// @access  Private
exports.getProviderStatus = async (_req, res) => {
  const settings = await ledgerStore.getSettings();
  res.status(200).json({
    success: true,
    providerStatus: escrowProvider.getProviderStatus(),
    commissionRatePercent: settings.commissionRatePercent
  });
};
