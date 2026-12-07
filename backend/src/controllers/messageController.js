const { supabaseAdmin } = require('../config/supabase');

// @desc    Get messages for the logged-in user (both received and sent)
// @route   GET /api/messages
// @access  Private
exports.getMyMessages = async (req, res) => {
  try {
    const userId = req.user.id;

    const [{ data: received, error: recErr }, { data: sent, error: sentErr }] = await Promise.all([
      supabaseAdmin
        .from('messages')
        .select('*')
        .eq('recipient_id', userId)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('messages')
        .select('*')
        .eq('sender_id', userId)
        .order('created_at', { ascending: false })
    ]);

    if (recErr || sentErr) {
      return res.status(400).json({
        success: false,
        message: recErr?.message || sentErr?.message || 'Error fetching messages'
      });
    }

    const combinedMap = new Map();
    for (const m of [...(received || []), ...(sent || [])]) {
      combinedMap.set(m.id, m);
    }

    const messages = Array.from(combinedMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );

    const unreadCount = (received || []).filter(m => !m.is_read).length;

    res.status(200).json({
      success: true,
      messages,
      unreadCount
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching messages'
    });
  }
};

// @desc    Send a message to another user or artist
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const { recipientId, artistId, title, body, commissionId } = req.body;
    const trimmedBody = (body || '').trim();

    if (!trimmedBody) {
      return res.status(400).json({
        success: false,
        message: 'Message text is required'
      });
    }

    let targetRecipientId = recipientId;
    if (!targetRecipientId && artistId) {
      const { data: artist } = await supabaseAdmin
        .from('artists')
        .select('user_id')
        .eq('id', artistId)
        .single();
      targetRecipientId = artist?.user_id;
    }

    if (!targetRecipientId) {
      return res.status(404).json({
        success: false,
        message: 'Recipient not found'
      });
    }

    const { data: senderProfile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name, role')
      .eq('id', req.user.id)
      .single();

    const { data: recipientProfile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name, role')
      .eq('id', targetRecipientId)
      .single();

    const senderName = senderProfile?.full_name || req.user.user_metadata?.full_name || req.user.email || 'Artreva User';
    const recipientName = recipientProfile?.full_name || 'Artreva User';

    const { data: message, error } = await supabaseAdmin
      .from('messages')
      .insert({
        recipient_id: targetRecipientId,
        recipient_name: recipientName,
        sender_id: req.user.id,
        sender_name: senderName,
        type: 'direct_message',
        title: (title || '').trim() || `Message from ${senderName}`,
        body: trimmedBody,
        metadata: {
          artistId: artistId || null,
          commissionId: commissionId || null
        },
        action_status: null,
        is_read: false
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(201).json({
      success: true,
      message: 'Message sent',
      data: message
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      success: false,
      message: 'Error sending message'
    });
  }
};

// @desc    Mark a message as read
// @route   PUT /api/messages/:id/read
// @access  Private
exports.markMessageRead = async (req, res) => {
  try {
    const { data: existing } = await supabaseAdmin
      .from('messages')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!existing || existing.recipient_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Message not found'
      });
    }

    const { data: updated, error } = await supabaseAdmin
      .from('messages')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ success: false, message: 'Error updating message' });
  }
};
