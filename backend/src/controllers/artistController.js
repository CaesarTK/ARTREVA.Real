const path = require('path');
const crypto = require('crypto');
const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const subscriptionStore = require('../utils/subscriptionStore');

const SUGGESTED_AVATARS = new Set([
  '/assets/avatars/avatar-1.jpg',
  '/assets/avatars/avatar-2.jpg',
  '/assets/avatars/avatar-3.jpg',
  '/assets/avatars/avatar-4.jpg'
]);

function getWorkMetaKey(artistId) {
  return `works/meta_${sanitizeKey(artistId)}.json`;
}

async function getWorkMetaMap(artistId) {
  if (!artistId) return {};
  const data = await readJson(getWorkMetaKey(artistId), { items: {} });
  return (data && typeof data.items === 'object' && data.items !== null) ? data.items : {};
}

async function saveWorkMetaEntry(artistId, fileId, meta) {
  if (!artistId || !fileId) return;
  const key = getWorkMetaKey(artistId);
  const store = await readJson(key, { items: {} });
  const items = (store && typeof store.items === 'object' && store.items !== null) ? { ...store.items } : {};
  items[String(fileId)] = meta;
  await writeJson(key, { items });
}

async function deleteWorkMetaEntry(artistId, fileId) {
  if (!artistId || !fileId) return;
  const key = getWorkMetaKey(artistId);
  const store = await readJson(key, { items: {} });
  if (store && typeof store.items === 'object' && store.items !== null && store.items[String(fileId)]) {
    const items = { ...store.items };
    delete items[String(fileId)];
    await writeJson(key, { items });
  }
}

async function findBestArtistByUserId(userId, selectColumns = '*, portfolio_files(*)') {
  if (!userId) return { artist: null, error: null };
  const { data: rows, error } = await supabaseAdmin
    .from('artists')
    .select(selectColumns)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    return { artist: null, error };
  }
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    return { artist: null, error: null };
  }
  const preferred =
    list.find(r => r.application_status === 'approved') ||
    list.find(r => r.application_status === 'pending') ||
    list[0];
  return { artist: preferred, error: null };
}

async function enrichArtists(artists) {
  if (!Array.isArray(artists) || artists.length === 0) return [];

  const userIds = [...new Set(artists.map(a => a.user_id).filter(Boolean))];
  const profileMap = new Map();
  const metaMap = new Map();

  if (userIds.length > 0) {
    const { data: profiles } = await supabaseAdmin
      .from('user_profiles')
      .select('id, full_name, role')
      .in('id', userIds);
    (profiles || []).forEach(p => profileMap.set(p.id, p));

    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        (usersData?.users || []).forEach(u => {
          metaMap.set(u.id, {
            avatar_url: u.user_metadata?.avatar_url || '',
            full_name: u.user_metadata?.full_name || '',
            email: u.email || '',
            artist_approval_status: u.user_metadata?.artist_approval_status || '',
            artist_activated: Boolean(u.user_metadata?.artist_activated)
          });
        });
      } catch (_err) {}
    }
  }

  let worksFiles = [];
  if (isSupabaseConfigured) {
    try {
      const { data: files } = await supabaseAdmin.storage.from('works').list('', { limit: 200 });
      worksFiles = Array.isArray(files) ? files : [];
    } catch (_err) {}
  }

  const [metaEntries, subContexts] = await Promise.all([
    Promise.all(artists.map(a => getWorkMetaMap(a.id).then(m => [a.id, m]))),
    Promise.all(
      artists.map(a =>
        a.application_status === 'approved'
          ? subscriptionStore.getArtistEffectiveContext(a.id, a.user_id).then(ctx => [a.id, ctx]).catch(() => [a.id, null])
          : Promise.resolve([a.id, null])
      )
    )
  ]);
  const workMetaByArtist = new Map(metaEntries);
  const subContextByArtist = new Map(subContexts);

  return artists.map(artist => {
    const subCtx = subContextByArtist.get(artist.id);
    const prof = profileMap.get(artist.user_id);
    const meta = metaMap.get(artist.user_id) || {};
    const workMeta = workMetaByArtist.get(artist.id) || {};
    const existingProfile = artist.user_profiles || {};
    const fullName = existingProfile.full_name || prof?.full_name || meta.full_name || artist.account_name || 'Artist';
    const avatarUrl = existingProfile.avatar_url || artist.avatar_url || meta.avatar_url || '';
    const isActivated = prof?.role === 'artist' || meta.artist_activated || (artist.application_status === 'approved' && !meta.artist_approval_status);
    const approvalActionStatus = prof?.role === 'artist' || meta.artist_activated
      ? 'accepted'
      : (meta.artist_approval_status || (artist.application_status === 'approved' ? 'accepted' : 'none'));

    const attachWorkMeta = (f) => {
      const m = workMeta[String(f.id)] || {};
      return {
        ...f,
        category: m.category || f.category || '',
        size: m.size || f.size || '',
        description: m.description || f.description || '',
        title: m.title || f.title || ''
      };
    };

    const dbFiles = (Array.isArray(artist.portfolio_files) ? artist.portfolio_files : []).map(attachWorkMeta);
    const seenUrls = new Set(dbFiles.map(f => (f.file_path || '').split('?')[0]));

    const bucketWorks = worksFiles
      .filter(f => f.name && f.name.startsWith(`work_${artist.id}_`))
      .map(f => {
        const { data: urlData } = supabaseAdmin.storage.from('works').getPublicUrl(f.name);
        return attachWorkMeta({
          id: `work-${f.name}`,
          artist_id: artist.id,
          file_path: urlData?.publicUrl || '',
          file_type: /\.(mp4|mov|avi|mkv)$/i.test(f.name) ? 'video' : 'image',
          file_size: f.metadata?.size || 0,
          created_at: f.created_at || artist.created_at
        });
      })
      .filter(w => w.file_path && !seenUrls.has(w.file_path.split('?')[0]));

    return {
      ...artist,
      avatar_url: avatarUrl,
      artist_activated: isActivated,
      approval_action_status: approvalActionStatus,
      subscription_tier: subCtx?.effectiveTier || 'free',
      subscription_plan_name: subCtx?.activePlan?.name || 'Free',
      priority_visibility: Boolean(subCtx?.permissions?.priorityVisibility),
      portfolio_files: [...dbFiles, ...bucketWorks],
      user_profiles: {
        full_name: fullName,
        email: existingProfile.email || meta.email || '',
        avatar_url: avatarUrl
      }
    };
  });
}

// @desc    Submit artist application
// @route   POST /api/artists/apply
// @access  Public / Private
exports.applyAsArtist = async (req, res) => {
  try {
    const crypto = require('crypto');
    const userId = req.user?.id || null;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Please sign in to submit an artist application'
      });
    }

    // Check if authenticated user already has an application
    const { artist: existingApplication } = await findBestArtistByUserId(userId, 'id, application_status, created_at');
    if (existingApplication) {
      return res.status(400).json({
        success: false,
        message: 'You have already submitted an artist application'
      });
    }

    // Normalize fields from both API payloads and artist-application.html form
    const phoneNumber = (req.body.phoneNumber || '').trim();
    const state = (req.body.state || req.body.cityState || '').trim();
    const address = (req.body.address || req.body.fullAddress || '').trim();
    const yearsOfExperience = req.body.yearsOfExperience ?? req.body.yearsExperience;
    const completedOrders = req.body.completedOrders ?? req.body.orderCapacity ?? '0';
    const rawAccountNumber = (req.body.accountNumber || '').trim();
    const bankName = (req.body.bankName || '').trim() || 'Not provided';
    const accountNumber = rawAccountNumber || '0000000000';
    const accountName = (req.body.accountName || req.body.artistName || req.body.fullLegalName || req.user?.user_metadata?.full_name || 'Artist').trim();
    const signature = (req.body.signature || req.body.applicantName || '').trim();

    if (!phoneNumber || !state || !address || yearsOfExperience === undefined || yearsOfExperience === '' || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    // Validate account number format only when supplied
    if (rawAccountNumber && !/^\d{10}$/.test(rawAccountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Account number must be 10 digits'
      });
    }

    // Portfolio images, videos, and profile links are optional
    const portfolioImages = [];
    const portfolioVideos = [];

    const uploadedImages = [
      ...(req.files?.portfolioImages || []),
      ...((req.files?.portfolioFiles || []).filter(f => f.mimetype?.startsWith('image/')))
    ];
    const uploadedVideos = [
      ...(req.files?.portfolioVideos || []),
      ...((req.files?.portfolioFiles || []).filter(f => f.mimetype?.startsWith('video/')))
    ];

    if (isSupabaseConfigured && (uploadedImages.length > 0 || uploadedVideos.length > 0)) {
      const { data: buckets } = await supabaseAdmin.storage.listBuckets().catch(() => ({ data: [] }));
      if (!Array.isArray(buckets) || !buckets.some(b => b.name === 'portfolios')) {
        await supabaseAdmin.storage.createBucket('portfolios', { public: true }).catch(() => {});
      }
    }

    for (const file of uploadedImages) {
      const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
      const fileName = `${userId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: false
        });

      if (uploadError) {
        console.error('Image upload error:', uploadError);
        continue;
      }

      const { data: urlData } = supabaseAdmin.storage
        .from('portfolios')
        .getPublicUrl(fileName);

      portfolioImages.push(urlData.publicUrl);
    }

    for (const file of uploadedVideos) {
      const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.mp4';
      const fileName = `${userId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: false
        });

      if (uploadError) {
        console.error('Video upload error:', uploadError);
        continue;
      }

      const { data: urlData } = supabaseAdmin.storage
        .from('portfolios')
        .getPublicUrl(fileName);

      portfolioVideos.push(urlData.publicUrl);
    }

    // Create artist application
    const { data: artist, error } = await supabaseAdmin
      .from('artists')
      .insert({
        user_id: userId,
        phone_number: phoneNumber,
        state,
        address,
        years_of_experience: parseInt(yearsOfExperience, 10) || 0,
        completed_orders: parseInt(completedOrders, 10) || 0,
        bank_name: bankName,
        account_number: accountNumber,
        account_name: accountName,
        signature,
        bio: req.body.aboutWork || '',
        specialties: req.body.mainMedium ? [req.body.mainMedium.trim()] : [],
        application_status: 'pending'
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    // Insert portfolio files only if any were uploaded
    const portfolioEntries = [
      ...portfolioImages.map(url => ({
        artist_id: artist.id,
        file_path: url,
        file_type: 'image',
        file_size: 0
      })),
      ...portfolioVideos.map(url => ({
        artist_id: artist.id,
        file_path: url,
        file_type: 'video',
        file_size: 0
      }))
    ];

    if (portfolioEntries.length > 0) {
      await supabaseAdmin.from('portfolio_files').insert(portfolioEntries);
    }

    res.status(201).json({
      success: true,
      message: 'Application submitted, response will be sent within 48 hours.',
      application: {
        id: artist.id,
        status: artist.application_status,
        submittedAt: artist.created_at
      }
    });
  } catch (error) {
    console.error('Apply as artist error:', error);
    res.status(500).json({
      success: false,
      message: 'Error submitting application. Please try again.'
    });
  }
};

// @desc    Get artist application status
// @route   GET /api/artists/application
// @access  Private
exports.getApplicationStatus = async (req, res) => {
  try {
    const [{ artist, error }, { data: profile }] = await Promise.all([
      findBestArtistByUserId(req.user.id, '*, portfolio_files (*)'),
      supabaseAdmin
        .from('user_profiles')
        .select('role, full_name')
        .eq('id', req.user.id)
        .single()
    ]);

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'No application found'
      });
    }

    const meta = req.user.user_metadata || {};
    const artistActivated = profile?.role === 'artist' || Boolean(meta.artist_activated);
    const approvalActionStatus = artistActivated
      ? 'accepted'
      : (meta.artist_approval_status || (artist.application_status === 'approved' ? 'pending' : 'none'));

    res.status(200).json({
      success: true,
      application: {
        ...artist,
        artist_activated: artistActivated,
        approval_action_status: approvalActionStatus
      }
    });
  } catch (error) {
    console.error('Get application error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching application'
    });
  }
};

// @desc    Accept approved artist upgrade and switch account to Artist Page
// @route   POST /api/artists/accept-update
// @access  Private
exports.acceptArtistUpgrade = async (req, res) => {
  try {
    const userId = req.user.id;
    const { artist, error } = await findBestArtistByUserId(userId, '*');

    if (error || !artist || artist.application_status !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'No approved artist application found for this account'
      });
    }

    const fullName = req.user.user_metadata?.full_name || artist.account_name || 'Artist';
    await supabaseAdmin
      .from('user_profiles')
      .upsert({ id: userId, full_name: fullName, role: 'artist' }, { onConflict: 'id' });

    await supabaseAdmin
      .from('artists')
      .update({ is_available: true })
      .eq('id', artist.id);

    const nextMeta = {
      ...(req.user.user_metadata || {}),
      artist_approval_status: 'accepted',
      artist_activated: true
    };
    if (supabaseAdmin.auth?.admin?.updateUserById) {
      await supabaseAdmin.auth.admin.updateUserById(userId, { user_metadata: nextMeta }).catch(() => {});
    }

    try {
      const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
      const notifKey = `notifications/${sanitizeKey(userId)}.json`;
      const store = await readJson(notifKey, { items: [] });
      if (Array.isArray(store.items) && store.items.length > 0) {
        const updated = store.items.map(item =>
          item.type === 'artist_approval' ? { ...item, action_status: 'accepted' } : item
        );
        await writeJson(notifKey, { items: updated });
      }
    } catch (_err) {}

    res.status(200).json({
      success: true,
      message: 'Welcome to Artreva as a verified artist!',
      user: {
        id: userId,
        fullName,
        email: req.user.email,
        role: 'artist',
        avatarUrl: nextMeta.avatar_url || '',
        artistActivated: true,
        artistApprovalStatus: 'accepted',
        isEmailVerified: Boolean(req.user.email_confirmed_at)
      }
    });
  } catch (error) {
    console.error('Accept artist upgrade error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to activate artist account'
    });
  }
};

// @desc    Decline approved artist upgrade and keep regular user account
// @route   POST /api/artists/reject-update
// @access  Private
exports.rejectArtistUpgrade = async (req, res) => {
  try {
    const userId = req.user.id;
    const { artist } = await findBestArtistByUserId(userId, 'id, account_name, application_status, created_at');

    const fullName = req.user.user_metadata?.full_name || artist?.account_name || 'User';
    await supabaseAdmin
      .from('user_profiles')
      .upsert({ id: userId, full_name: fullName, role: 'client' }, { onConflict: 'id' });

    if (artist?.id) {
      await supabaseAdmin
        .from('artists')
        .update({ is_available: false })
        .eq('id', artist.id);
    }

    const nextMeta = {
      ...(req.user.user_metadata || {}),
      artist_approval_status: 'declined',
      artist_activated: false
    };
    if (supabaseAdmin.auth?.admin?.updateUserById) {
      await supabaseAdmin.auth.admin.updateUserById(userId, { user_metadata: nextMeta }).catch(() => {});
    }

    try {
      const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
      const notifKey = `notifications/${sanitizeKey(userId)}.json`;
      const store = await readJson(notifKey, { items: [] });
      if (Array.isArray(store.items) && store.items.length > 0) {
        const updated = store.items.map(item =>
          item.type === 'artist_approval' ? { ...item, action_status: 'declined' } : item
        );
        await writeJson(notifKey, { items: updated });
      }
    } catch (_err) {}

    res.status(200).json({
      success: true,
      message: 'Your account remains a regular user account.',
      user: {
        id: userId,
        fullName,
        email: req.user.email,
        role: 'client',
        avatarUrl: nextMeta.avatar_url || '',
        artistActivated: false,
        artistApprovalStatus: 'declined',
        isEmailVerified: Boolean(req.user.email_confirmed_at)
      }
    });
  } catch (error) {
    console.error('Reject artist upgrade error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to update artist preference'
    });
  }
};

// @desc    Get all artists (approved)
// @route   GET /api/artists
// @access  Public
exports.getAllArtists = async (req, res) => {
  try {
    const { sortBy = 'rating' } = req.query;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const offset = (pageNum - 1) * limitNum;

    const { data: artists, error, count } = await supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `, { count: 'exact' })
      .eq('application_status', 'approved')
      .eq('is_available', true)
      .order(sortBy === 'rating' ? 'rating' : 'created_at', { ascending: false })
      .range(offset, offset + limitNum - 1);

    if (error && error.code !== 'PGRST103') {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const stripSensitivePublicFields = (a) => {
      const { account_number, bank_name, phone_number, address, ...safeArtist } = a;
      return safeArtist;
    };

    const enrichedArtists = (await enrichArtists(artists || []))
      .filter(a => a.approval_action_status !== 'pending' && a.approval_action_status !== 'declined')
      .map(stripSensitivePublicFields);

    res.status(200).json({
      success: true,
      artists: enrichedArtists,
      totalPages: Math.ceil((count || 0) / limitNum),
      currentPage: pageNum,
      totalArtists: enrichedArtists.length
    });
  } catch (error) {
    console.error('Get artists error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artists'
    });
  }
};

// @desc    Get current signed-in artist's own profile
// @route   GET /api/artists/me
// @access  Private
exports.getMyArtistProfile = async (req, res) => {
  try {
    const { artist, error } = await findBestArtistByUserId(req.user.id, '*, portfolio_files(*)');

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist profile not found'
      });
    }

    const [enriched] = await enrichArtists([artist]);

    res.status(200).json({
      success: true,
      artist: enriched
    });
  } catch (error) {
    console.error('Get my artist profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artist profile'
    });
  }
};

// @desc    Get full Artist Studio bundle (artist profile, works, commissions with escrow ledgers, messages)
// @route   GET /api/artists/studio/me
// @access  Private (Artist)
exports.getMyArtistStudio = async (req, res) => {
  try {
    const { artist, error } = await findBestArtistByUserId(req.user.id, '*, portfolio_files(*)');

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist profile not found'
      });
    }

    const ledgerStore = require('../utils/ledgerStore');
    const [[enriched], commissionsStore, orderLedgers, { data: dbMessages }] = await Promise.all([
      enrichArtists([artist]),
      readJson('commissions/all.json', { items: [] }),
      ledgerStore.getAllOrderLedgers(),
      supabaseAdmin
        .from('messages')
        .select('*')
        .eq('recipient_id', req.user.id)
        .order('created_at', { ascending: false })
        .limit(50)
    ]);

    const commissions = (Array.isArray(commissionsStore?.items) ? commissionsStore.items : [])
      .filter(c => c.artist_user_id === req.user.id || c.artist_id === artist.id)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .map(c => ({
        ...c,
        financial: orderLedgers[String(c.id)] || null
      }));

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      artist: enriched,
      artworks: enriched.portfolio_files || [],
      commissions,
      messages: dbMessages || []
    });
  } catch (error) {
    console.error('Get artist studio error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artist studio data'
    });
  }
};

// @desc    Get artist by ID
// @route   GET /api/artists/:id
// @access  Public
exports.getArtistById = async (req, res) => {
  try {
    const { data: artist, error } = await supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `)
      .eq('id', req.params.id)
      .eq('application_status', 'approved')
      .single();

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist not found'
      });
    }

    const [enriched] = await enrichArtists([artist]);
    const { account_number, bank_name, phone_number, address, ...safeArtist } = enriched;

    res.status(200).json({
      success: true,
      artist: safeArtist
    });
  } catch (error) {
    console.error('Get artist error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artist'
    });
  }
};

// @desc    Update artist profile (bio, specialties, availability, fullName, suggested avatar)
// @route   PUT /api/artists/profile
// @access  Private (Artist only)
exports.updateProfile = async (req, res) => {
  try {
    const { artist } = await findBestArtistByUserId(req.user.id, '*');

    if (!artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist profile not found'
      });
    }

    if (artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can update their profile'
      });
    }

    const { bio, specialties, isAvailable, avatarUrl, fullName } = req.body;
    const updates = {};

    if (bio !== undefined) updates.bio = bio;
    if (specialties !== undefined) {
      updates.specialties = Array.isArray(specialties)
        ? specialties
        : String(specialties).split(',').map(s => s.trim()).filter(Boolean);
    }
    if (isAvailable !== undefined) updates.is_available = Boolean(isAvailable);

    let updatedArtist = artist;
    if (Object.keys(updates).length > 0) {
      const { data, error } = await supabaseAdmin
        .from('artists')
        .update(updates)
        .eq('id', artist.id)
        .select('*, portfolio_files(*)')
        .single();

      if (error) {
        return res.status(400).json({
          success: false,
          message: error.message
        });
      }
      updatedArtist = data;
    }

    const metaUpdates = { ...(req.user.user_metadata || {}) };
    let shouldUpdateMeta = false;

    if (typeof fullName === 'string' && fullName.trim()) {
      const cleanName = fullName.trim().slice(0, 100);
      metaUpdates.full_name = cleanName;
      shouldUpdateMeta = true;
      await supabaseAdmin
        .from('user_profiles')
        .upsert({ id: req.user.id, full_name: cleanName }, { onConflict: 'id' });
    }

    if (typeof avatarUrl === 'string') {
      const trimmedAvatar = avatarUrl.trim();
      let isValidAvatar = trimmedAvatar === '' || SUGGESTED_AVATARS.has(trimmedAvatar);
      if (!isValidAvatar) {
        try {
          const parsedAvatar = new URL(trimmedAvatar);
          isValidAvatar = (parsedAvatar.protocol === 'https:' || parsedAvatar.protocol === 'http:') && !parsedAvatar.username && !parsedAvatar.password;
        } catch (_err) {}
      }
      if (isValidAvatar) {
        metaUpdates.avatar_url = trimmedAvatar;
        shouldUpdateMeta = true;
      } else {
        return res.status(400).json({
          success: false,
          message: 'Invalid avatar URL'
        });
      }
    }

    if (shouldUpdateMeta && supabaseAdmin.auth?.admin?.updateUserById) {
      await supabaseAdmin.auth.admin.updateUserById(req.user.id, {
        user_metadata: metaUpdates
      });
    }

    const [enriched] = await enrichArtists([updatedArtist]);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      artist: enriched
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating profile'
    });
  }
};

// @desc    Upload custom artist profile image
// @route   POST /api/artists/avatar
// @access  Private (Artist only)
exports.uploadArtistAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select a profile image'
      });
    }

    if (req.file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: 'Profile image must be under 5MB'
      });
    }

    const userId = req.user.id;
    const ext = path.extname(req.file.originalname || '').toLowerCase() || '.jpg';
    const fileName = `artist_avatar_${userId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    let avatarUrl = '';

    if (isSupabaseConfigured) {
      const { data: buckets } = await supabaseAdmin.storage.listBuckets().catch(() => ({ data: [] }));
      if (!Array.isArray(buckets) || !buckets.some(b => b.name === 'profiles')) {
        await supabaseAdmin.storage.createBucket('profiles', { public: true }).catch(() => {});
      }
      const { error: uploadError } = await supabaseAdmin.storage
        .from('profiles')
        .upload(fileName, req.file.buffer, {
          contentType: req.file.mimetype || 'image/jpeg',
          upsert: false,
          cacheControl: '0'
        });

      if (uploadError) {
        return res.status(400).json({
          success: false,
          message: uploadError.message || 'Error uploading profile image'
        });
      }

      const { data: urlData } = supabaseAdmin.storage.from('profiles').getPublicUrl(fileName);
      avatarUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    } else {
      avatarUrl = `data:${req.file.mimetype || 'image/jpeg'};base64,${req.file.buffer.toString('base64')}`;
    }

    await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: {
        ...(req.user.user_metadata || {}),
        avatar_url: avatarUrl
      }
    });

    res.status(200).json({
      success: true,
      message: 'Artist profile image updated successfully',
      avatarUrl
    });
  } catch (error) {
    console.error('Upload artist avatar error:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading profile image'
    });
  }
};

// @desc    Upload new portfolio work for the signed-in approved artist
// @route   POST /api/artists/works
// @access  Private (Artist only)
exports.uploadArtistWork = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image or video file'
      });
    }

    const { artist } = await findBestArtistByUserId(req.user.id, 'id, user_id, application_status, created_at, portfolio_files(*)');

    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can add portfolio works'
      });
    }

    const isVideo = req.file.mimetype?.startsWith('video/');
    const subCtx = await subscriptionStore.getArtistEffectiveContext(artist.id, req.user.id);
    const perms = subCtx?.permissions || {};
    const planLabel = subCtx?.activePlan?.name || 'Free';

    if (isVideo && perms.allowVideoUploads === false) {
      return res.status(403).json({
        success: false,
        code: 'SUBSCRIPTION_VIDEO_RESTRICTED',
        message: `Video uploads are not included in your current ${planLabel} plan. Upgrade to Reva Pro to upload process videos.`
      });
    }

    if (Number.isFinite(perms.maxPortfolioWorks) && perms.maxPortfolioWorks > 0) {
      const currentWorksCount = Array.isArray(artist.portfolio_files) ? artist.portfolio_files.length : 0;
      if (currentWorksCount >= perms.maxPortfolioWorks) {
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_PORTFOLIO_LIMIT',
          message: `You have reached the portfolio limit (${perms.maxPortfolioWorks} artworks) for the ${planLabel} plan. Upgrade to Reva Pro to publish more works.`
        });
      }
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase() || (isVideo ? '.mp4' : '.jpg');
    const fileName = `${req.user.id}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    let fileUrl = '';

    if (isSupabaseConfigured) {
      const { data: buckets } = await supabaseAdmin.storage.listBuckets().catch(() => ({ data: [] }));
      if (!Array.isArray(buckets) || !buckets.some(b => b.name === 'portfolios')) {
        await supabaseAdmin.storage.createBucket('portfolios', { public: true }).catch(() => {});
      }
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(fileName, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false,
          cacheControl: '0'
        });

      if (uploadError) {
        return res.status(400).json({
          success: false,
          message: uploadError.message
        });
      }

      const { data: urlData } = supabaseAdmin.storage.from('portfolios').getPublicUrl(fileName);
      fileUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    } else {
      fileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    }

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('portfolio_files')
      .insert({
        artist_id: artist.id,
        file_path: fileUrl,
        file_type: isVideo ? 'video' : 'image',
        file_size: req.file.size || 0
      })
      .select()
      .single();

    if (insertErr) {
      return res.status(400).json({
        success: false,
        message: insertErr.message
      });
    }

    const workCategory = String(req.body?.category || '').trim().slice(0, 80);
    const workSize = String(req.body?.size || '').trim().slice(0, 120);
    const workDescription = String(req.body?.description || '').trim().slice(0, 1000);
    const workTitle = String(req.body?.title || '').trim().slice(0, 120);

    if (workCategory || workSize || workDescription || workTitle) {
      await saveWorkMetaEntry(artist.id, inserted.id, {
        category: workCategory,
        size: workSize,
        description: workDescription,
        title: workTitle
      });
    }

    res.status(201).json({
      success: true,
      message: 'Artwork uploaded successfully',
      work: {
        ...inserted,
        category: workCategory,
        size: workSize,
        description: workDescription,
        title: workTitle
      }
    });
  } catch (error) {
    console.error('Upload artist work error:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading artwork'
    });
  }
};

// @desc    Delete one of the signed-in artist's portfolio works
// @route   DELETE /api/artists/works/:fileId
// @access  Private (Artist only)
exports.deleteArtistWork = async (req, res) => {
  try {
    const fileId = req.params.fileId;
    const { artist } = await findBestArtistByUserId(req.user.id, 'id, application_status, created_at');

    if (!artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist profile not found'
      });
    }

    if (fileId.startsWith('work-') && isSupabaseConfigured) {
      const objName = fileId.slice(5);
      if (objName.startsWith(`work_${artist.id}_`)) {
        await supabaseAdmin.storage.from('works').remove([objName]);
        await deleteWorkMetaEntry(artist.id, fileId);
        return res.status(200).json({ success: true, message: 'Artwork deleted' });
      }
      return res.status(403).json({ success: false, message: 'Not authorized to remove this file' });
    }

    const { data: existing } = await supabaseAdmin
      .from('portfolio_files')
      .select('*')
      .eq('id', fileId)
      .eq('artist_id', artist.id)
      .single();

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Portfolio item not found'
      });
    }

    await supabaseAdmin.from('portfolio_files').delete().eq('id', fileId);
    await deleteWorkMetaEntry(artist.id, fileId);

    const marker = '/storage/v1/object/public/portfolios/';
    const idx = (existing.file_path || '').indexOf(marker);
    if (isSupabaseConfigured && idx !== -1) {
      const storagePath = decodeURIComponent(existing.file_path.slice(idx + marker.length).split('?')[0]);
      await supabaseAdmin.storage.from('portfolios').remove([storagePath]).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'Artwork removed'
    });
  } catch (error) {
    console.error('Delete artist work error:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing artwork'
    });
  }
};
