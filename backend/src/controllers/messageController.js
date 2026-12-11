const crypto = require('crypto');
const path = require('path');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { saveUploadFile } = require('../utils/uploadHelper');
const ledgerStore = require('../utils/ledgerStore');
const {
  hasUserAcknowledgedSafety,
  detectOffPlatformSolicitation
} = require('./safetyController');

const THREAD_PREFIX = 'messages/thread_';
const INDEX_KEY = 'messages/index.json';
const ANNOUNCEMENTS_KEY = 'announcements/list.json';

function getThreadKey(userA, userB) {
  const sorted = [String(userA), String(userB)].sort();
  return `${THREAD_PREFIX}${sanitizeKey(sorted[0])}__${sanitizeKey(sorted[1])}.json`;
}

async function getAllUsersDirectory() {
  const [{ data: profiles }, { data: admins }, { data: artists }] = await Promise.all([
    supabaseAdmin.from('user_profiles').select('id, full_name, role, created_at'),
    supabaseAdmin.from('admins').select('id, full_name, role'),
    supabaseAdmin.from('artists').select('id, user_id, application_status, specialties, state, account_name')
  ]);

  const adminIds = new Set((admins || []).map(a => a.id));
  const adminMap = new Map((admins || []).map(a => [a.id, a]));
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

    const adm = adminMap.get(u.id);
    const prof = profileMap.get(u.id);
    const artist = artistByUserId.get(u.id);
    const approvalMeta = u.user_metadata?.artist_approval_status;
    const isApprovedArtist = Boolean(
      artist?.application_status === 'approved' &&
      approvalMeta !== 'pending' &&
      approvalMeta !== 'declined' &&
      (prof?.role === 'artist' || u.user_metadata?.artist_activated === true || !approvalMeta)
    );
    const isAdmin = adminIds.has(u.id);
    const role = isApprovedArtist ? 'artist' : (isAdmin ? 'admin' : (prof?.role || 'client'));

    directory.set(u.id, {
      id: u.id,
      artistId: artist?.id || null,
      fullName: (isAdmin ? (adm?.full_name || prof?.full_name || u.user_metadata?.full_name || 'Artreva Admin') : (prof?.full_name || u.user_metadata?.full_name || artist?.account_name || (u.email ? u.email.split('@')[0] : 'User'))),
      role,
      avatarUrl: u.user_metadata?.avatar_url || '',
      specialties: artist?.specialties || [],
      state: artist?.state || '',
      isApprovedArtist,
      isAdmin
    });
  }

  for (const prof of (profiles || [])) {
    if (directory.has(prof.id)) continue;
    const adm = adminMap.get(prof.id);
    const artist = artistByUserId.get(prof.id);
    const isApprovedArtist = artist?.application_status === 'approved';
    const isAdmin = adminIds.has(prof.id);
    directory.set(prof.id, {
      id: prof.id,
      artistId: artist?.id || null,
      fullName: isAdmin ? (adm?.full_name || prof.full_name || 'Artreva Admin') : (prof.full_name || artist?.account_name || 'User'),
      role: isApprovedArtist ? 'artist' : (isAdmin ? 'admin' : (prof.role || 'client')),
      avatarUrl: '',
      specialties: artist?.specialties || [],
      state: artist?.state || '',
      isApprovedArtist,
      isAdmin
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

  for (const adm of (admins || [])) {
    if (directory.has(adm.id)) continue;
    directory.set(adm.id, {
      id: adm.id,
      artistId: null,
      fullName: adm.full_name || 'Artreva Admin',
      role: 'admin',
      avatarUrl: '',
      specialties: [],
      state: '',
      isApprovedArtist: false,
      isAdmin: true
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
        const isAdmin = adminIds.has(u.id);
        const record = {
          id: u.id,
          artistId: artist?.id || null,
          fullName: isAdmin ? (u.user_metadata?.full_name || 'Artreva Admin') : (u.user_metadata?.full_name || artist?.account_name || (u.email ? u.email.split('@')[0] : 'User')),
          role: isApprovedArtist ? 'artist' : (isAdmin ? 'admin' : 'client'),
          avatarUrl: u.user_metadata?.avatar_url || '',
          specialties: artist?.specialties || [],
          state: artist?.state || '',
          isApprovedArtist,
          isAdmin
        };
        directory.set(u.id, record);
        return record;
      }
    } catch (_err) {}
  }

  return null;
}

async function appendDirectMessage({ senderId, recipientId, content = '', meta = null }) {
  const cleanContent = String(content || '');
  const newMessage = {
    id: crypto.randomUUID(),
    senderId,
    recipientId,
    content: cleanContent,
    meta: meta && typeof meta === 'object' ? meta : null,
    read: false,
    createdAt: new Date().toISOString()
  };

  const threadKey = getThreadKey(senderId, recipientId);
  const threadData = await readJson(threadKey, { messages: [] });
  const messages = [...(threadData.messages || []), newMessage];
  await writeJson(threadKey, { messages });

  const index = await readJson(INDEX_KEY, { conversations: [] });
  const participants = [senderId, recipientId].sort();
  const key = participants.join('__');
  const convs = Array.isArray(index.conversations) ? [...index.conversations] : [];
  const existingIdx = convs.findIndex(c => c.key === key);

  const previewText = cleanContent.trim()
    ? cleanContent.trim().slice(0, 140)
    : (newMessage.meta?.imageUrl ? 'Sent a confirmation image' : '');

  const prevUnread = existingIdx !== -1 ? (convs[existingIdx].unreadBy || {}) : {};
  const nextEntry = {
    key,
    participants,
    lastMessage: previewText,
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
  return newMessage;
}

// @desc    Get basic inbox messages summary & role-targeted announcements for current user
// @route   GET /api/messages
// @access  Private
exports.getInboxSummary = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const notifKey = `notifications/${sanitizeKey(currentUserId)}.json`;
    const [index, notifStore, annStore, { data: profile }, { data: artist }] = await Promise.all([
      readJson(INDEX_KEY, { conversations: [] }),
      readJson(notifKey, { items: [] }),
      readJson(ANNOUNCEMENTS_KEY, { items: [] }),
      supabaseAdmin.from('user_profiles').select('role').eq('id', currentUserId).single(),
      supabaseAdmin.from('artists').select('application_status').eq('user_id', currentUserId).single()
    ]);

    const approvalMeta = req.user.user_metadata?.artist_approval_status;
    const isActivatedArtist = Boolean(
      profile?.role === 'artist' ||
      req.user.user_metadata?.artist_activated === true ||
      (artist?.application_status === 'approved' && approvalMeta !== 'pending' && approvalMeta !== 'declined')
    );

    const dismissedSet = new Set(Array.isArray(notifStore?.dismissedAnnouncements) ? notifStore.dismissedAnnouncements : []);
    const allAnnouncements = Array.isArray(annStore?.items) ? annStore.items : [];
    const visibleAnnouncements = allAnnouncements.filter(a => {
      if (!a || dismissedSet.has(a.id)) return false;
      const aud = (a.audience || 'all').toLowerCase();
      if (aud === 'artists') return isActivatedArtist;
      if (aud === 'clients') return !isActivatedArtist;
      return aud === 'all';
    });

    const myConvos = (index.conversations || []).filter(
      c => Array.isArray(c.participants) && c.participants.includes(currentUserId)
    );
    const unreadDirectCount = myConvos.reduce((sum, c) => sum + ((c.unreadBy && c.unreadBy[currentUserId]) || 0), 0);

    res.status(200).json({
      success: true,
      role: isActivatedArtist ? 'artist' : 'client',
      messages: Array.isArray(notifStore?.items) ? notifStore.items : [],
      announcements: visibleAnnouncements,
      conversationsCount: myConvos.length,
      unreadDirectCount
    });
  } catch (error) {
    console.error('Get inbox summary error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading messages'
    });
  }
};

// @desc    Dismiss an announcement for the current user
// @route   POST /api/messages/announcements/:id/dismiss
// @access  Private
exports.dismissAnnouncement = async (req, res) => {
  try {
    const annId = req.params.id;
    const notifKey = `notifications/${sanitizeKey(req.user.id)}.json`;
    const notifStore = await readJson(notifKey, { items: [] });
    const dismissed = Array.isArray(notifStore?.dismissedAnnouncements) ? [...notifStore.dismissedAnnouncements] : [];
    if (annId && !dismissed.includes(annId)) {
      dismissed.push(annId);
    }
    await writeJson(notifKey, {
      ...(notifStore || {}),
      items: Array.isArray(notifStore?.items) ? notifStore.items : [],
      dismissedAnnouncements: dismissed
    });
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Dismiss announcement error:', error);
    res.status(500).json({ success: false, message: 'Unable to dismiss announcement' });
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
    const ackStatus = await hasUserAcknowledgedSafety(req.user);
    if (!ackStatus.acknowledged) {
      return res.status(403).json({
        success: false,
        code: 'SAFETY_POLICY_ACK_REQUIRED',
        policyVersion: ackStatus.policyVersion,
        message: 'Please acknowledge the Artreva Off-Platform Communication & Transaction Policy before messaging.'
      });
    }

    const senderId = req.user.id;
    const rawRecipientId = String(req.body?.recipientId || '').trim();
    const rawContent = req.body?.content ?? req.body?.body ?? req.body?.message ?? '';
    const content = String(rawContent).trim();
    const hasImage = Boolean(req.file);

    if (!rawRecipientId) {
      return res.status(400).json({
        success: false,
        message: 'Please choose a valid recipient'
      });
    }

    if (!content && !hasImage) {
      return res.status(400).json({
        success: false,
        message: 'Please write a message or attach an image'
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

    let imageMeta = null;
    if (req.file) {
      const ext = path.extname(req.file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
      const fileName = `msg_${sanitizeKey(senderId)}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const imageUrl = await saveUploadFile('messages', fileName, req.file);
      imageMeta = {
        attachmentType: 'image',
        imageUrl,
        imageName: String(req.file.originalname || fileName).slice(0, 180)
      };
    }

    const safetyCheck = content
      ? detectOffPlatformSolicitation(content)
      : { flagged: false, matchedCategories: [], reminder: '' };

    let messageMeta = null;
    if (imageMeta || safetyCheck.flagged) {
      messageMeta = {
        ...(imageMeta || {}),
        ...(safetyCheck.flagged
          ? { safetyFlagged: true, matchedCategories: safetyCheck.matchedCategories }
          : {})
      };
    }

    const newMessage = await appendDirectMessage({
      senderId,
      recipientId,
      content,
      meta: messageMeta
    });

    if (safetyCheck.flagged) {
      await ledgerStore.appendAuditLog({
        action: 'off_platform_solicitation_detected',
        actorId: senderId,
        actorRole: 'user',
        details: {
          source: 'direct_message',
          recipientId,
          matchedCategories: safetyCheck.matchedCategories
        }
      });
    }

    res.status(201).json({
      success: true,
      message: newMessage,
      ...(safetyCheck.flagged ? { safetyWarning: safetyCheck.reminder } : {})
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      success: false,
      message: 'Error sending message'
    });
  }
};

exports._helpers = {
  getThreadKey,
  INDEX_KEY,
  ANNOUNCEMENTS_KEY,
  getAllUsersDirectory,
  resolvePartnerRecord,
  appendDirectMessage
};
