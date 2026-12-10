const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { _helpers: msgHelpers } = require('./messageController');

const COMMISSIONS_KEY = 'commissions/all.json';
const PART_PAYMENT_RATE = 0.3;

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

function calculatePartPayment(totalAmount) {
  const cleanTotal = Math.max(0, Math.round(Number(totalAmount) || 0));
  if (cleanTotal <= 0) {
    return { totalAmount: 0, partPaymentAmount: 0, balanceAmount: 0 };
  }
  const partPaymentAmount = Math.round(cleanTotal * PART_PAYMENT_RATE);
  const balanceAmount = Math.max(0, cleanTotal - partPaymentAmount);
  return { totalAmount: cleanTotal, partPaymentAmount, balanceAmount };
}

function formatNaira(amount) {
  return `₦${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString()}`;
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

// @desc    Submit a commission request to an artist (no part payment applies until artist approves)
// @route   POST /api/commissions
// @access  Private
exports.createCommission = async (req, res) => {
  try {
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
      const fileName = `ref_${req.user.id}_${Date.now()}_${req.file.originalname || 'reference.jpg'}`;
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
      part_payment_rate: PART_PAYMENT_RATE,
      part_payment_amount: 0, // Policy does NOT apply until artist accepts
      balance_amount: parsedBudget,
      part_payment_due: false,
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

    // Notify artist via notification store & direct thread so artist can review the reference photo
    await pushUserNotification(artist.user_id, {
      id: `comm_req_${commission.id}`,
      type: 'commission_request',
      title: `New Commission Request (${cleanSize})`,
      body: `${clientName} requested a ${cleanSize} commission (Budget: ${cleanBudget}, Needed by: ${cleanDeadline}). Review the reference photo and respond before any part payment applies.`,
      commissionId: commission.id,
      artistId: artist.id,
      size: cleanSize,
      budget: cleanBudget,
      deadline: cleanDeadline,
      referencePhotoUrl,
      created_at: now
    });

    const msgContent = `New commission request (${cleanSize}) — Budget: ${cleanBudget}, Needed by: ${cleanDeadline}.${cleanNotes ? ` Notes: ${cleanNotes}` : ''} Please check the reference image and approve if you can take this work.`;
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
      message: 'Commission request sent! No part payment is needed until the artist reviews your reference and approves the work.',
      commission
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
    let items = (await readCommissionsList()).filter(c => c.client_id === req.user.id);

    if (status && status !== 'all') {
      items = items.filter(c => c.status === status);
    }

    items.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    res.status(200).json({
      success: true,
      commissions: items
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
    const items = (await readCommissionsList())
      .filter(c => c.artist_user_id === req.user.id)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    res.status(200).json({
      success: true,
      commissions: items
    });
  } catch (error) {
    console.error('Get artist commissions error:', error);
    res.status(500).json({ success: false, message: 'Error fetching commission requests' });
  }
};

// @desc    Artist responds to or updates commission request status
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
    const idx = list.findIndex(c => c.id === req.params.id);
    const existing = idx !== -1 ? list[idx] : null;

    if (!existing || existing.artist_user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Commission request not found'
      });
    }

    if (status === 'in-progress' && existing.payment_status === 'unpaid') {
      const partText = existing.part_payment_amount > 0 ? formatNaira(existing.part_payment_amount) : 'the agreed part payment';
      return res.status(400).json({
        success: false,
        message: `Waiting for client to make the part payment of ${partText} before work can commence.`
      });
    }

    const now = new Date().toISOString();
    const note = String(req.body?.note || req.body?.message || req.body?.reason || '').trim();
    let updated = { ...existing, status, updated_at: now };

    if (status === 'accepted') {
      const suppliedPrice = parseBudgetAmount(req.body?.agreedPrice);
      const fallbackPrice = existing.agreed_price || existing.total_amount || parseBudgetAmount(existing.budget_text || existing.budget);
      const resolvedTotal = suppliedPrice > 0 ? suppliedPrice : fallbackPrice;
      const calc = calculatePartPayment(resolvedTotal);

      updated = {
        ...updated,
        total_amount: calc.totalAmount,
        agreed_price: calc.totalAmount,
        part_payment_amount: calc.partPaymentAmount,
        balance_amount: calc.balanceAmount,
        part_payment_due: existing.payment_status === 'unpaid',
        approved_at: now,
        artist_response_message: note
      };

      const partText = calc.partPaymentAmount > 0 ? formatNaira(calc.partPaymentAmount) : 'the part payment';
      const subText = `Make part payment of ${partText} for work to commence.`;

      await pushUserNotification(existing.client_id, {
        id: `comm_approved_${existing.id}`,
        type: 'commission_approved',
        title: 'Your commissioned work has been approved',
        body: subText,
        commissionId: existing.id,
        artistId: existing.artist_id,
        artistUserId: existing.artist_user_id,
        artistName: existing.artist_name,
        size: existing.size,
        totalAmount: calc.totalAmount,
        partPaymentAmount: calc.partPaymentAmount,
        balanceAmount: calc.balanceAmount,
        paymentStatus: existing.payment_status || 'unpaid',
        action_status: existing.payment_status === 'unpaid' ? 'part_payment_due' : 'partial_paid',
        referencePhotoUrl: existing.reference_photo_url || '',
        created_at: now
      });

      const approvalChatText = [
        'Your commissioned work has been approved.',
        subText,
        calc.totalAmount > 0
          ? `Agreed Total: ${formatNaira(calc.totalAmount)} · Part Payment (30%): ${formatNaira(calc.partPaymentAmount)} · Balance on Completion: ${formatNaira(calc.balanceAmount)}`
          : '',
        note ? `Artist note: ${note}` : ''
      ].filter(Boolean).join('\n');

      await msgHelpers.appendDirectMessage({
        senderId: req.user.id,
        recipientId: existing.client_id,
        content: approvalChatText,
        meta: {
          type: 'commission_approved',
          commissionId: existing.id,
          artistId: existing.artist_id,
          artistName: existing.artist_name,
          size: existing.size,
          totalAmount: calc.totalAmount,
          partPaymentAmount: calc.partPaymentAmount,
          balanceAmount: calc.balanceAmount,
          note
        }
      });
    } else if (status === 'declined') {
      updated = {
        ...updated,
        part_payment_due: false,
        part_payment_amount: 0,
        rejection_reason: note
      };

      await pushUserNotification(existing.client_id, {
        id: `comm_declined_${existing.id}`,
        type: 'commission_update',
        title: 'Commission request declined',
        body: `${existing.artist_name} could not accept your ${existing.size} commission request.${note ? ` Note: ${note}` : ''}`,
        commissionId: existing.id,
        artistId: existing.artist_id,
        status: 'declined',
        created_at: now
      });

      await msgHelpers.appendDirectMessage({
        senderId: req.user.id,
        recipientId: existing.client_id,
        content: `${existing.artist_name} declined your ${existing.size} commission request.${note ? ` Reason: ${note}` : ''}`,
        meta: {
          type: 'commission_declined',
          commissionId: existing.id
        }
      });
    } else {
      const label = status === 'in-progress' ? 'is now in progress' : 'has been marked completed';
      await pushUserNotification(existing.client_id, {
        id: `comm_${status}_${existing.id}`,
        type: 'commission_update',
        title: status === 'in-progress' ? 'Commission work started' : 'Commission completed',
        body: `${existing.artist_name} updated your ${existing.size} commission: it ${label}.`,
        commissionId: existing.id,
        artistId: existing.artist_id,
        status,
        created_at: now
      });

      await msgHelpers.appendDirectMessage({
        senderId: req.user.id,
        recipientId: existing.client_id,
        content: `Your ${existing.size} commissioned work ${label}.${note ? ` ${note}` : ''}`,
        meta: {
          type: 'commission_update',
          commissionId: existing.id,
          status
        }
      });
    }

    list[idx] = updated;
    await writeCommissionsList(list);
    await mirrorCommissionToDb(updated, 'update');

    res.status(200).json({
      success: true,
      message: status === 'accepted'
        ? `Commission approved. Client notified to pay ${formatNaira(updated.part_payment_amount)} part payment.`
        : `Commission marked as ${status}`,
      commission: updated
    });
  } catch (error) {
    console.error('Update commission status error:', error);
    res.status(500).json({ success: false, message: 'Error updating commission status' });
  }
};

// @desc    Client completes auto-calculated part payment after artist approves commission
// @route   POST /api/commissions/:id/pay-part
// @access  Private (Client)
exports.payPartPayment = async (req, res) => {
  try {
    const list = await readCommissionsList();
    const idx = list.findIndex(c => c.id === req.params.id);
    const existing = idx !== -1 ? list[idx] : null;

    if (!existing || existing.client_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Commission order not found'
      });
    }

    if (existing.status !== 'accepted') {
      return res.status(400).json({
        success: false,
        message: 'Part payment only applies after the artist has approved your commission request.'
      });
    }

    if (existing.payment_status === 'partial' || existing.payment_status === 'paid') {
      return res.status(200).json({
        success: true,
        message: 'Part payment has already been completed.',
        commission: existing
      });
    }

    const now = new Date().toISOString();
    const updated = {
      ...existing,
      payment_status: 'partial',
      part_payment_due: false,
      part_payment_paid_at: now,
      payment_method: String(req.body?.paymentMethod || 'Escrow Transfer').trim().slice(0, 60),
      updated_at: now
    };

    list[idx] = updated;
    await writeCommissionsList(list);
    await mirrorCommissionToDb(updated, 'update');

    // Update client's approval notification state so banner clears immediately
    try {
      const notifKey = `notifications/${sanitizeKey(existing.client_id)}.json`;
      const cur = await readJson(notifKey, { items: [] });
      if (Array.isArray(cur?.items)) {
        const nextItems = cur.items.map(item =>
          (item.type === 'commission_approved' && item.commissionId === existing.id)
            ? { ...item, paymentStatus: 'partial', action_status: 'partial_paid' }
            : item
        );
        await writeJson(notifKey, { ...cur, items: nextItems });
      }
    } catch (_err) {}

    const partText = formatNaira(updated.part_payment_amount);
    await pushUserNotification(existing.artist_user_id, {
      id: `comm_part_paid_${existing.id}`,
      type: 'commission_part_paid',
      title: 'Part payment received — ready to start',
      body: `${existing.client_name} completed the part payment of ${partText} for their ${existing.size} commission. Work can now commence.`,
      commissionId: existing.id,
      created_at: now
    });

    await msgHelpers.appendDirectMessage({
      senderId: req.user.id,
      recipientId: existing.artist_user_id,
      content: `Part payment of ${partText} has been completed for the ${existing.size} commissioned work. Work can now commence!`,
      meta: {
        type: 'commission_part_paid',
        commissionId: existing.id,
        partPaymentAmount: updated.part_payment_amount
      }
    });

    res.status(200).json({
      success: true,
      message: `Part payment of ${partText} confirmed! Work can now commence.`,
      commission: updated
    });
  } catch (error) {
    console.error('Pay part payment error:', error);
    res.status(500).json({ success: false, message: 'Error processing part payment' });
  }
};
