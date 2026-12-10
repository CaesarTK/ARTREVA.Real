const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');

const THREAD_PREFIX = 'messages/thread_';
const INDEX_KEY = 'messages/index.json';

function getThreadKey(userA, userB) {
  const sorted = [String(userA), String(userB)].sort();
  return `${THREAD_PREFIX}${sanitizeKey(sorted[0])}__${sanitizeKey(sorted[1])}.json`;
}

async function getAllUsersDirectory() {
  const [{ data: profiles }, { data: admins }, { data: artists }] = await Promise.all([
    supabaseAdmin.from('user_profiles').select('id, full_name, role, created_at'),
    supabaseAdmin.from('admins').select('id'),
    supabaseAdmin.from('artists').select('id, user_id, application_status, specialties, state, account_name')
  ]);

  const adminIds = new Set((admins || []).map(a => a.id));
  const profileMap = new Map((profiles || []).map(p => [p.id, p]));
  const artistByUserId = new Map();
  const artistIdToUserId = new Map();

  for (const a of (artists || [])) {
    if (a.id && a.user_id) {
      artistIdToUserId.set(String(a.id), String(a.user_id));
    }
    if (!a.user_id) continue;
    const existing = artistByUserId.get(a.user_id);
    if (!existing || a.application_status === 'approved') {
      artistByUserId.set(a.user_id, a);
    }
  }

  const directory = new Map();

  let authUsers = [];
  if (supabaseAdmin.auth?.admin?.listUsers) {
    try {
      const { data } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      authUsers = data?.users || [];
    } catch (_err) {}
  }

  for (const u of authUsers) {
    const status = u.user_metadata?.account_status;
    const isBanned = u.banned_until && new Date(u.banned_until) > new Date();
    if (status === 'suspended' || status === 'deactivated' || isBanned) continue;

    const prof = profileMap.get(u.id);
    const artist = artistByUserId.get(u.id);
    const approvalMeta = u.user_metadata?.artist_approval_status;
    const isApprovedArtist = Boolean(
      artist?.application_status === 'approved' &&
      approvalMeta !== 'pending' &&
      approvalMeta !== 'declined' &&
      (prof?.role === 'artist' || u.user_metadata?.artist_activated === true || !approvalMeta)
    );
    const role = isApprovedArtist ? 'artist' : (prof?.role || 'client');

    directory.set(u.id, {
      id: u.id,
      artistId: artist?.id || null,
      fullName: prof?.full_name || u.user_metadata?.full_name || artist?.account_name || (u.email ? u.email.split('@')[0] : 'User'),
      role,
      avatarUrl: u.user_metadata?.avatar_url || '',
      specialties: artist?.specialties || [],
      state: artist?.state || '',
      isApprovedArtist,
      isAdmin: adminIds.has(u.id)
    });
  }

  for (const prof of (profiles || [])) {
    if (directory.has(prof.id)) continue;
    const artist = artistByUserId.get(prof.id);
    const isApprovedArtist = artist?.application_status === 'approved';
    directory.set(prof.id, {
      id: prof.id,
      artistId: artist?.id || null,
      fullName: prof.full_name || artist?.account_name || 'User',
      role: isApprovedArtist ? 'artist' : (prof.role || 'client'),
      avatarUrl: '',
      specialties: artist?.specialties || [],
      state: artist?.state || '',
      isApprovedArtist,
      isAdmin: adminIds.has(prof.id)
    });
  }

  for (const [userId, artist] of artistByUserId.entries()) {
    if (directory.has(userId)) continue;
    const isApprovedArtist = artist?.application_status === 'approved';
    directory.set(userId, {
      id: userId,
      artistId: artist?.id || null,
      fullName: artist?.account_name || 'Artreva Artist',
      role: isApprovedArtist ? 'artist' : 'client',
      avatarUrl: '',
      specialties: artist?.specialties || [],
      state: artist?.state || '',
      isApprovedArtist,
      isAdmin: adminIds.has(userId)
    });
  }

  return { directory, artistIdToUserId, artistByUserId, adminIds };
}

async function resolvePartnerRecord(rawId, directoryCtx) {
  const cleanId = String(rawId || '').trim();
  if (!cleanId) return null;

  const { directory, artistIdToUserId, artistByUserId, adminIds } = directoryCtx;
  const targetUserId = artistIdToUserId.get(cleanId) || cleanId;
  if (directory.has(targetUserId)) {
    return directory.get(targetUserId);
  }

  if (supabaseAdmin.auth?.admin?.getUserById) {
    try {
      const { data } = await supabaseAdmin.auth.admin.getUserById(targetUserId);
      const u = data?.user;
      if (u) {
        const status = u.user_metadata?.account_status;
        const isBanned = u.banned_until && new Date(u.banned_until) > new Date();
        if (status === 'suspended' || status === 'deactivated' || isBanned) {
          return null;
        }
        const artist = artistByUserId.get(u.id);
        const isApprovedArtist = artist?.application_status === 'approved';
        const record = {
          id: u.id,
          artistId: artist?.id || null,
          fullName: u.user_metadata?.full_name || artist?.account_name || (u.email ? u.email.split('@')[0] : 'User'),
          role: isApprovedArtist ? 'artist' : 'client',
          avatarUrl: u.user_metadata?.avatar_url || '',
          specialties: artist?.specialties || [],
          state: artist?.state || '',
          isApprovedArtist,
          isAdmin: adminIds.has(u.id)
        };
        directory.set(u.id, record);
        return record;
      }
    } catch (_err) {}
  }

  return null;
}

// @desc    Get basic inbox messages summary for current user
// @route   GET /api/messages
// @access  Private
exports.getInboxSummary = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const notifKey = `notifications/${sanitizeKey(currentUserId)}.json`;
    const [index, notifStore] = await Promise.all([
      readJson(INDEX_KEY, { conversations: [] }),
      readJson(notifKey, { items: [] })
    ]);
    const myConvos = (index.conversations || []).filter(
      c => Array.isArray(c.participants) && c.participants.includes(currentUserId)
    );
    res.status(200).json({
      success: true,
      messages: Array.isArray(notifStore?.items) ? notifStore.items : [],
      conversationsCount: myConvos.length
    });
  } catch (error) {
    console.error('Get inbox summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading messages'
    });
  }
};

// @desc    Get messaging contacts (clients see approved artists; artists see clients + artists)
// @route   GET /api/messages/contacts
// @access  Private
exports.getContacts = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const [{ directory }, index] = await Promise.all([
      getAllUsersDirectory(),
      readJson(INDEX_KEY, { conversations: [] })
    ]);
    const me = directory.get(currentUserId);
    const myRole = me?.role || 'client';

    const existingPartnerIds = new Set(
      (index.conversations || [])
        .filter(c => Array.isArray(c.participants) && c.participants.includes(currentUserId))
        .map(c => c.participants.find(p => p !== currentUserId))
    );

    let contacts = Array.from(directory.values()).filter(
      u => u.id !== currentUserId && (!u.isAdmin || u.isApprovedArtist || existingPartnerIds.has(u.id))
    );

    if (myRole !== 'artist') {
      // Clients can start new conversations with approved artists (or anyone they already messaged)
      contacts = contacts.filter(u => u.isApprovedArtist || existingPartnerIds.has(u.id));
    }

    contacts.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'artist' ? -1 : 1;
      return (a.fullName || '').localeCompare(b.fullName || '');
    });

    res.status(200).json({
      success: true,
      myRole,
      contacts
    });
  } catch (error) {
    console.error('Get contacts error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading contacts'
    });
  }
};

// @desc    Get conversations list for signed-in user
// @route   GET /api/messages/conversations
// @access  Private
exports.getConversations = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const [{ directory }, index] = await Promise.all([
      getAllUsersDirectory(),
      readJson(INDEX_KEY, { conversations: [] })
    ]);

    const userConvos = (index.conversations || [])
      .filter(c => Array.isArray(c.participants) && c.participants.includes(currentUserId))
      .map(c => {
        const partnerId = c.participants.find(p => p !== currentUserId) || currentUserId;
        const partner = directory.get(partnerId) || {
          id: partnerId,
          fullName: 'Artreva User',
          role: 'client',
          avatarUrl: ''
        };
        const unreadCount = (c.unreadBy && c.unreadBy[currentUserId]) || 0;
        return {
          partnerId,
          partner,
          lastMessage: c.lastMessage || '',
          lastSenderId: c.lastSenderId || null,
          updatedAt: c.updatedAt || null,
          unreadCount
        };
      })
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

    res.status(200).json({
      success: true,
      conversations: userConvos
    });
  } catch (error) {
    console.error('Get conversations error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading conversations'
    });
  }
};

// @desc    Get messages in a two-way thread with another user
// @route   GET /api/messages/thread/:otherUserId
// @access  Private
exports.getThread = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const rawOtherUserId = req.params.otherUserId;

    if (!rawOtherUserId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid recipient user'
      });
    }

    const directoryCtx = await getAllUsersDirectory();
    const partner = await resolvePartnerRecord(rawOtherUserId, directoryCtx);
    if (!partner) {
      return res.status(404).json({
        success: false,
        message: 'Conversation user not found'
      });
    }

    const otherUserId = partner.id;
    if (otherUserId === currentUserId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot message yourself'
      });
    }

    const threadKey = getThreadKey(currentUserId, otherUserId);
    const threadData = await readJson(threadKey, { messages: [] });
    let changed = false;

    const messages = (threadData.messages || []).map(m => {
      if (m.recipientId === currentUserId && !m.read) {
        changed = true;
        return { ...m, read: true };
      }
      return m;
    });

    if (changed) {
      await writeJson(threadKey, { messages });
      const index = await readJson(INDEX_KEY, { conversations: [] });
      const participantsKey = [currentUserId, otherUserId].sort().join('__');
      const convIdx = (index.conversations || []).findIndex(c => c.key === participantsKey);
      if (convIdx !== -1 && index.conversations[convIdx].unreadBy) {
        index.conversations[convIdx].unreadBy[currentUserId] = 0;
        await writeJson(INDEX_KEY, index);
      }
    }

    res.status(200).json({
      success: true,
      partner,
      messages
    });
  } catch (error) {
    console.error('Get thread error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading conversation'
    });
  }
};

// @desc    Send a message from current user to recipient
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const senderId = req.user.id;
    const rawRecipientId = String(req.body?.recipientId || '').trim();
    const rawContent = req.body?.content ?? req.body?.body ?? req.body?.message ?? '';
    const content = String(rawContent).trim();

    if (!rawRecipientId) {
      return res.status(400).json({
        success: false,
        message: 'Please choose a valid recipient'
      });
    }

    if (!content) {
      return res.status(400).json({
        success: false,
        message: 'Message cannot be empty'
      });
    }

    if (content.length > 2000) {
      return res.status(400).json({
        success: false,
        message: 'Message cannot exceed 2000 characters'
      });
    }

    const directoryCtx = await getAllUsersDirectory();
    const recipient = await resolvePartnerRecord(rawRecipientId, directoryCtx);
    if (!recipient) {
      return res.status(404).json({
        success: false,
        message: 'Recipient account not found or unavailable'
      });
    }

    const recipientId = recipient.id;
    if (recipientId === senderId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot send a message to yourself'
      });
    }

    const newMessage = {
      id: crypto.randomUUID(),
      senderId,
      recipientId,
      content,
      read: false,
      createdAt: new Date().toISOString()
    };

    const threadKey = getThreadKey(senderId, recipientId);
    const threadData = await readJson(threadKey, { messages: [] });
    const messages = [...(threadData.messages || []), newMessage];
    await writeJson(threadKey, { messages });

    // Update conversations index
    const index = await readJson(INDEX_KEY, { conversations: [] });
    const participants = [senderId, recipientId].sort();
    const key = participants.join('__');
    const convs = Array.isArray(index.conversations) ? [...index.conversations] : [];
    const existingIdx = convs.findIndex(c => c.key === key);

    const prevUnread = existingIdx !== -1 ? (convs[existingIdx].unreadBy || {}) : {};
    const nextEntry = {
      key,
      participants,
      lastMessage: content.slice(0, 140),
      lastSenderId: senderId,
      updatedAt: newMessage.createdAt,
      unreadBy: {
        ...prevUnread,
        [senderId]: 0,
        [recipientId]: (prevUnread[recipientId] || 0) + 1
      }
    };

    if (existingIdx !== -1) {
      convs[existingIdx] = nextEntry;
    } else {
      convs.push(nextEntry);
    }

    await writeJson(INDEX_KEY, { conversations: convs });

    res.status(201).json({
      success: true,
      message: newMessage
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      success: false,
      message: 'Error sending message'
    });
  }
};
