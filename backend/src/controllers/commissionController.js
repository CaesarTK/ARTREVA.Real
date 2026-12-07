const { supabaseAdmin } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');

// @desc    Submit a commission request to an artist
// @route   POST /api/commissions
// @access  Private
exports.createCommission = async (req, res) => {
  try {
    const { artistId, size, budget, deadline, notes, workId } = req.body;

    if (!artistId || !size || !budget || !deadline) {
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

    let referencePhotoUrl = '';
    if (req.file) {
      const fileName = `ref_${req.user.id}_${Date.now()}_${req.file.originalname}`;
      referencePhotoUrl = await saveUploadFile('commissions', fileName, req.file);
    }

    const { data: clientProfile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name')
      .eq('id', req.user.id)
      .single();

    const { data: artistProfile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name')
      .eq('id', artist.user_id)
      .single();

    const clientName = clientProfile?.full_name || req.user.user_metadata?.full_name || req.user.email || 'Client';
    const artistName = artist.artist_name || artistProfile?.full_name || artist.account_name || 'Artist';

    const { data: commission, error } = await supabaseAdmin
      .from('commissions')
      .insert({
        client_id: req.user.id,
        client_name: clientName,
        client_email: req.user.email || '',
        artist_id: artist.id,
        artist_user_id: artist.user_id,
        artist_name: artistName,
        work_id: workId || null,
        size,
        budget,
        deadline,
        notes: (notes || '').trim(),
        reference_photo_url: referencePhotoUrl,
        status: 'pending'
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    // Notify artist in their Messages inbox
    await supabaseAdmin.from('messages').insert({
      recipient_id: artist.user_id,
      recipient_name: artistName,
      sender_id: req.user.id,
      sender_name: clientName,
      type: 'commission_request',
      title: `New Commission Request (${size})`,
      body: `${clientName} requested a ${size} piece with budget ${budget} (needed by ${deadline}).${notes ? ` Notes: ${notes}` : ''}`,
      metadata: {
        commissionId: commission.id,
        artistId: artist.id,
        size,
        budget,
        deadline,
        referencePhotoUrl
      },
      action_status: null,
      is_read: false
    });

    res.status(201).json({
      success: true,
      message: 'Commission request sent successfully',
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
    let query = supabaseAdmin
      .from('commissions')
      .select('*')
      .eq('client_id', req.user.id);

    if (status && status !== 'all') {
      query = query.eq('status', status);
    }

    const { data: commissions, error } = await query.order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    res.status(200).json({
      success: true,
      commissions: commissions || []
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
    const { data: commissions, error } = await supabaseAdmin
      .from('commissions')
      .select('*')
      .eq('artist_user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    res.status(200).json({
      success: true,
      commissions: commissions || []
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
    const { status } = req.body;
    const allowed = ['accepted', 'in-progress', 'completed', 'declined'];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid commission status'
      });
    }

    const { data: existing } = await supabaseAdmin
      .from('commissions')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!existing || existing.artist_user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Commission request not found'
      });
    }

    const { data: updated, error } = await supabaseAdmin
      .from('commissions')
      .update({ status })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    await supabaseAdmin.from('messages').insert({
      recipient_id: existing.client_id,
      recipient_name: existing.client_name,
      sender_id: req.user.id,
      sender_name: existing.artist_name,
      type: 'commission_update',
      title: `Commission ${status.replace('-', ' ')}`,
      body: `${existing.artist_name} updated your ${existing.size} commission request status to "${status}".`,
      metadata: {
        commissionId: existing.id,
        artistId: existing.artist_id,
        status
      },
      action_status: null,
      is_read: false
    });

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
