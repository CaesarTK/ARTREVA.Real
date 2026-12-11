const crypto = require('crypto');
const path = require('path');
const { supabaseAdmin } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const ledgerStore = require('../utils/ledgerStore');
const { _helpers: msgHelpers } = require('./messageController');
const {
  hasUserAcknowledgedSafety,
  detectOffPlatformSolicitation
} = require('./safetyController');

const COMMISSIONS_KEY = 'commissions/all.json';

function parseBudgetAmount(rawValue) {
  if (typeof rawValue === 'number' && Number.isFinite(rawValue) && rawValue > 0) {
    return Math.round(rawValue);
  }
  const normalized = String(rawValue || '').replace(/,/g, '');
  const matches = normalized.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return 0;
  const nums = matches.map(n => Math.round(Number(n))).filter(n => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return 0;
  return nums[nums.length - 1];
}

async function readCommissionsList() {
  const store = await readJson(COMMISSIONS_KEY, { items: [] });
  return Array.isArray(store?.items) ? store.items : [];
}

async function writeCommissionsList(items) {
  await writeJson(COMMISSIONS_KEY, { items });
}

async function pushUserNotification(userId, entry) {
  const notifKey = `notifications/${sanitizeKey(userId)}.json`;
  const cur = await readJson(notifKey, { items: [] });
  const curItems = Array.isArray(cur?.items) ? cur.items : [];
  curItems.unshift(entry);
  await writeJson(notifKey, {
    ...(cur || {}),
    items: curItems.slice(0, 120)
  });
}

async function mirrorCommissionToDb(record, mode = 'insert') {
  try {
    const dbStatus = record.status === 'declined' ? 'rejected' : record.status;
    const dbBudget = Math.max(1, record.agreed_price || record.total_amount || 1);
    const parsedDeadline = new Date(record.deadline);
    const isoDeadline = Number.isNaN(parsedDeadline.getTime())
      ? new Date(Date.now() + 7 * 86400000).toISOString()
      : parsedDeadline.toISOString();

    if (mode === 'insert') {
      await supabaseAdmin.from('commissions').insert({
        id: record.id,
        client_id: record.client_id,
        artist_id: record.artist_id,
        title: `Custom ${record.size} Artwork`,
        description: record.notes || `Commission request (${record.size})`,
        category: 'custom',
        size: record.size,
        budget: dbBudget,
        agreed_price: record.agreed_price || null,
        deadline: isoDeadline,
        status: dbStatus,
        payment_status: record.payment_status || 'unpaid',
        rejection_reason: record.rejection_reason || null
      });
    } else {
      await supabaseAdmin
        .from('commissions')
        .update({
          status: dbStatus,
          agreed_price: record.agreed_price || null,
          payment_status: record.payment_status || 'unpaid',
          rejection_reason: record.rejection_reason || null,
          completed_at: record.status === 'completed' ? new Date().toISOString() : null
        })
        .eq('id', record.id);
    }
  } catch (_err) {
    // Non-blocking mirror so live Supabase constraints never break appStore flow
  }
}

// @desc    Submit a commission request to an artist (requires safety policy ack; full upfront Paystack payment follows quotation acceptance)
// @route   POST /api/commissions
// @access  Private
exports.createCommission = async (req, res) => {
  try {
    const ackStatus = await hasUserAcknowledgedSafety(req.user);
    if (!ackStatus.acknowledged) {
      return res.status(403).json({
        success: false,
        code: 'SAFETY_POLICY_ACK_REQUIRED',
        policyVersion: ackStatus.policyVersion,
        message: 'Please acknowledge the Artreva Off-Platform Communication & Transaction Policy before requesting a commission.'
      });
    }

    const { artistId, size, customSize, budget, deadline, notes, workId } = req.body;
    const cleanSize = (size === 'custom' && customSize ? String(customSize).trim() : String(size || '').trim());
    const cleanBudget = String(budget || '').trim();
    const cleanDeadline = String(deadline || '').trim();
    const cleanNotes = String(notes || '').trim();

    if (!artistId || !cleanSize || !cleanBudget || !cleanDeadline) {
      return res.status(400).json({
        success: false,
        message: 'Please provide artist, size, budget, and deadline'
      });
    }

    const { data: artist, error: artistErr } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('id', artistId)
      .eq('application_status', 'approved')
      .single();

    if (artistErr || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist not found'
      });
    }

    if (artist.user_id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'You cannot send a commission request to yourself'
      });
    }

    let referencePhotoUrl = '';
    if (req.file) {
      const ext = path.extname(req.file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
      const fileName = `ref_${req.user.id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      referencePhotoUrl = await saveUploadFile('commissions', fileName, req.file);
    }

    const [{ data: clientProfile }, { data: artistProfile }] = await Promise.all([
      supabaseAdmin.from('user_profiles').select('full_name').eq('id', req.user.id).single(),
      supabaseAdmin.from('user_profiles').select('full_name').eq('id', artist.user_id).single()
    ]);

    const clientName = clientProfile?.full_name || req.user.user_metadata?.full_name || req.user.email || 'Client';
    const artistName = artistProfile?.full_name || artist.artist_name || artist.account_name || 'Artist';
    const parsedBudget = parseBudgetAmount(cleanBudget);
    const now = new Date().toISOString();

    const commission = {
      id: crypto.randomUUID(),
      client_id: req.user.id,
      client_name: clientName,
      client_email: req.user.email || '',
      artist_id: artist.id,
      artist_user_id: artist.user_id,
      artist_name: artistName,
      work_id: workId || null,
      size: cleanSize,
      budget: cleanBudget,
      budget_text: cleanBudget,
      total_amount: parsedBudget,
      agreed_price: parsedBudget || null,
      payment_status: 'unpaid',
      deadline: cleanDeadline,
      notes: cleanNotes,
      reference_photo_url: referencePhotoUrl,
      status: 'pending',
      artist_response_message: '',
      rejection_reason: '',
      created_at: now,
      updated_at: now
    };

    const list = await readCommissionsList();
    list.unshift(commission);
    await writeCommissionsList(list);
    await mirrorCommissionToDb(commission, 'insert');

    const orderLedger = await ledgerStore.upsertOrderLedger(commission.id, (prev) => ({
      ...prev,
      artistId: artist.id,
      artistUserId: artist.user_id,
      clientId: req.user.id,
      orderStage: 'Requested - Awaiting Artist Quotation',
      paymentStatus: 'unpaid',
      escrowStatus: 'not_started',
      disputeStatus: 'none'
    }));

    const safetyCheck = detectOffPlatformSolicitation(`${cleanNotes} ${cleanBudget}`);
    if (safetyCheck.flagged) {
      await ledgerStore.appendAuditLog({
        action: 'off_platform_solicitation_detected',
        actorId: req.user.id,
        actorRole: 'client',
        orderId: String(commission.id),
        artistId: artist.id,
        clientId: req.user.id,
        details: {
          source: 'commission_request',
          matchedCategories: safetyCheck.matchedCategories
        }
      });
    }

    await pushUserNotification(artist.user_id, {
      id: `comm_req_${commission.id}`,
      type: 'commission_request',
      title: `New Commission Request (${cleanSize})`,
      body: `${clientName} requested a ${cleanSize} commission (Budget: ${cleanBudget}, Needed by: ${cleanDeadline}). Inspect the reference and send an official quotation on Artreva.`,
      commissionId: commission.id,
      artistId: artist.id,
      size: cleanSize,
      budget: cleanBudget,
      deadline: cleanDeadline,
      referencePhotoUrl,
      created_at: now
    });

    const msgContent = `New commission request (${cleanSize}) — Proposed Budget: ${cleanBudget}, Needed by: ${cleanDeadline}.${cleanNotes ? ` Notes: ${cleanNotes}` : ''} Review the reference image and send an official Artreva quotation.`;
    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: artist.user_id,
      content: msgContent,
      meta: {
        type: 'commission_request',
        commissionId: commission.id,
        artistId: artist.id,
        size: cleanSize,
        budget: cleanBudget,
        deadline: cleanDeadline,
        notes: cleanNotes,
        referencePhotoUrl
      }
    });

    res.status(201).json({
      success: true,
      message: 'Commission request sent! Once the artist sends an official quotation, you can accept and pay the full agreed price through Paystack Checkout.',
      commission: { ...commission, financial: orderLedger },
      ...(safetyCheck.flagged ? { safetyWarning: safetyCheck.reminder } : {})
    });
  } catch (error) {
    console.error('Create commission error:', error);
    res.status(500).json({
      success: false,
      message: 'Error submitting commission request'
    });
  }
};

// @desc    Get commissions created by current client
// @route   GET /api/commissions/my
// @access  Private
exports.getMyCommissions = async (req, res) => {
  try {
    const { status } = req.query;
    const [allItems, orderLedgers, settings] = await Promise.all([
      readCommissionsList(),
      ledgerStore.getAllOrderLedgers(),
      ledgerStore.getSettings()
    ]);

    let items = allItems.filter(c => c.client_id === req.user.id);
    if (status && status !== 'all') {
      items = items.filter(c => c.status === status);
    }

    items.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    const enriched = items.map(c => ({
      ...c,
      financial: orderLedgers[String(c.id)] || null
    }));

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      commissionRatePercent: settings.commissionRatePercent,
      commissions: enriched
    });
  } catch (error) {
    console.error('Get my commissions error:', error);
    res.status(500).json({ success: false, message: 'Error fetching orders' });
  }
};

// @desc    Get commission requests received by the signed-in artist
// @route   GET /api/commissions/artist
// @access  Private (Artist)
exports.getArtistCommissions = async (req, res) => {
  try {
    const subscriptionStore = require('../utils/subscriptionStore');
    const [allItems, orderLedgers, settings, artistRes] = await Promise.all([
      readCommissionsList(),
      ledgerStore.getAllOrderLedgers(),
      ledgerStore.getSettings(),
      supabaseAdmin
        .from('artists')
        .select('id, application_status')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
    ]);

    const artistList = Array.isArray(artistRes?.data) ? artistRes.data : [];
    const artist = artistList.find(a => a.application_status === 'approved') || artistList[0] || null;
    const commissionRatePercent = artist
      ? await subscriptionStore.getArtistEffectiveCommissionRate(artist.id, req.user.id)
      : settings.commissionRatePercent;

    const items = allItems
      .filter(c => c.artist_user_id === req.user.id)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .map(c => ({
        ...c,
        financial: orderLedgers[String(c.id)] || null
      }));

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      commissionRatePercent,
      commissions: items
    });
  } catch (error) {
    console.error('Get artist commissions error:', error);
    res.status(500).json({ success: false, message: 'Error fetching commission requests' });
  }
};

// @desc    Update commission request status (artist)
// @route   PUT /api/commissions/:id/status
// @access  Private (Artist)
exports.updateCommissionStatus = async (req, res) => {
  try {
    const rawStatus = String(req.body?.status || '').trim().toLowerCase();
    const status = rawStatus === 'approved' ? 'accepted' : rawStatus === 'rejected' ? 'declined' : rawStatus;
    const allowed = ['accepted', 'in-progress', 'completed', 'declined'];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid commission status'
      });
    }

    const list = await readCommissionsList();
    const idx = list.findIndex(c => String(c.id) === String(req.params.id));
    const existing = idx !== -1 ? list[idx] : null;

    if (!existing || existing.artist_user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Commission request not found'
      });
    }

    const orderLedger = await ledgerStore.getOrderLedger(req.params.id);

    if (status === 'completed' && orderLedger?.paymentStatus === 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Use Mark Completed & Delivered to submit delivery confirmation for paid orders.'
      });
    }

    if (status === 'accepted' && existing.status === 'pending') {
      const subscriptionStore = require('../utils/subscriptionStore');
      const subCtx = await subscriptionStore.getArtistEffectiveContext(existing.artist_id, req.user.id);
      const maxActive = subCtx?.permissions?.maxActiveCommissions;
      if (Number.isFinite(maxActive) && maxActive > 0) {
        const activeStatuses = new Set(['accepted', 'in-progress', 'review', 'revision']);
        const activeCount = list.filter(
          c => c.id !== existing.id &&
               (c.artist_id === existing.artist_id || c.artist_user_id === req.user.id) &&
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

    if (status === 'in-progress' && orderLedger?.paymentStatus !== 'confirmed') {
      return res.status(400).json({
        success: false,
        message: 'Send an official quotation and wait for customer Paystack payment confirmation before starting work.'
      });
    }

    const now = new Date().toISOString();
    const note = String(req.body?.note || req.body?.message || req.body?.reason || '').trim();
    const updated = {
      ...existing,
      status,
      ...(status === 'declined' ? { rejection_reason: note } : {}),
      updated_at: now
    };

    list[idx] = updated;
    await writeCommissionsList(list);
    await mirrorCommissionToDb(updated, 'update');

    if (status === 'declined') {
      await ledgerStore.upsertOrderLedger(req.params.id, (prev) => ({
        ...prev,
        orderStage: 'Declined by Artist'
      }));
    } else if (status === 'accepted' && !orderLedger?.quotation) {
      await ledgerStore.upsertOrderLedger(req.params.id, (prev) => ({
        ...prev,
        orderStage: 'Accepted - Send Official Quotation'
      }));
    }

    await pushUserNotification(existing.client_id, {
      id: `comm_${status}_${existing.id}`,
      type: 'commission_update',
      title: `Commission ${status.replace('-', ' ')}`,
      body: `${existing.artist_name} updated your ${existing.size} commission request status to "${status}".${note ? ` Note: ${note}` : ''}`,
      commissionId: existing.id,
      artistId: existing.artist_id,
      status,
      created_at: now
    });

    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: existing.client_id,
      content: `${existing.artist_name} updated your ${existing.size} commission request status to "${status}".${note ? ` ${note}` : ''}`,
      meta: {
        type: 'commission_update',
        commissionId: existing.id,
        status
      }
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: `Commission marked as ${status}`,
      commission: updated
    });
  } catch (error) {
    console.error('Update commission status error:', error);
    res.status(500).json({ success: false, message: 'Error updating commission status' });
  }
};

// @desc    Legacy part-payment endpoint disabled: full upfront payment is strictly required
// @route   POST /api/commissions/:id/pay-part
// @access  Private (Client)
exports.payPartPayment = async (_req, res) => {
  return res.status(400).json({
    success: false,
    code: 'PARTIAL_PAYMENT_NOT_ALLOWED',
    message: 'Partial payments are not allowed on Artreva. Customers must accept the artist quotation and pay the full agreed artwork price via Paystack Checkout.'
  });
};
