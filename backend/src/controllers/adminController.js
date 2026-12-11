const path = require('path');
const crypto = require('crypto');
const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
const { _helpers: msgHelpers } = require('./messageController');

async function getWorkMetaMap(artistId) {
  if (!artistId) return {};
  const data = await readJson(`works/meta_${sanitizeKey(artistId)}.json`, { items: {} });
  return (data && typeof data.items === 'object' && data.items !== null) ? data.items : {};
}

async function deleteWorkMetaEntry(artistId, fileId) {
  if (!artistId || !fileId) return;
  const key = `works/meta_${sanitizeKey(artistId)}.json`;
  const store = await readJson(key, { items: {} });
  if (store && typeof store.items === 'object' && store.items !== null && store.items[String(fileId)]) {
    const items = { ...store.items };
    delete items[String(fileId)];
    await writeJson(key, { items });
  }
}

async function attachProfiles(artists, prefetchedAuthUsers = null) {
  if (!Array.isArray(artists) || artists.length === 0) return artists || [];

  const userIds = [...new Set(artists.map(a => a.user_id).filter(Boolean))];
  const profileMap = new Map();
  const emailMap = new Map();
  const avatarMap = new Map();

  if (userIds.length > 0) {
    try {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('id, full_name')
        .in('id', userIds);

      (profiles || []).forEach(p => profileMap.set(p.id, p));
    } catch (_e) {}

    if (Array.isArray(prefetchedAuthUsers)) {
      prefetchedAuthUsers.forEach(u => {
        emailMap.set(u.id, u.email || '');
        avatarMap.set(u.id, u.user_metadata?.avatar_url || '');
      });
    } else if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        (usersData?.users || []).forEach(u => {
          emailMap.set(u.id, u.email || '');
          avatarMap.set(u.id, u.user_metadata?.avatar_url || '');
        });
      } catch (_e) {}
    }
  }

  let worksFiles = [];
  if (isSupabaseConfigured) {
    try {
      const { data: files } = await supabaseAdmin.storage.from('works').list('', { limit: 200 });
      worksFiles = Array.isArray(files) ? files : [];
    } catch (_e) {}
  }

  const workMetaEntries = await Promise.all(
    artists.map(a => getWorkMetaMap(a.id).then(m => [a.id, m]))
  );
  const workMetaByArtist = new Map(workMetaEntries);

  return artists.map(artist => {
    const prof = profileMap.get(artist.user_id);
    const existing = artist.user_profiles;
    const workMeta = workMetaByArtist.get(artist.id) || {};
    const fullName = existing?.full_name || prof?.full_name || artist.account_name || 'Artist Applicant';
    const email = existing?.email || prof?.email || emailMap.get(artist.user_id) || '';
    const avatarUrl = existing?.avatar_url || avatarMap.get(artist.user_id) || '';

    const attachMeta = (f) => {
      const m = workMeta[String(f.id)] || {};
      return {
        ...f,
        category: m.category || f.category || '',
        size: m.size || f.size || '',
        description: m.description || f.description || '',
        title: m.title || f.title || ''
      };
    };

    const dbFiles = (Array.isArray(artist.portfolio_files) ? artist.portfolio_files : []).map(attachMeta);
    const seenUrls = new Set(dbFiles.map(f => (f.file_path || '').split('?')[0]));
    const bucketWorks = worksFiles
      .filter(f => f.name && f.name.startsWith(`work_${artist.id}_`))
      .map(f => {
        const { data: urlData } = supabaseAdmin.storage.from('works').getPublicUrl(f.name);
        return attachMeta({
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
      portfolio_files: [...dbFiles, ...bucketWorks],
      user_profiles: {
        full_name: fullName,
        email,
        avatar_url: avatarUrl
      }
    };
  });
}

// @desc    Get all artist applications
// @route   GET /api/admin/artists/applications
// @access  Private (Admin)
exports.getArtistApplications = async (req, res) => {
  try {
    const { status = 'pending' } = req.query;
    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    let query = supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `, { count: 'exact' });

    if (status && status !== 'all') {
      query = query.eq('application_status', status);
    }

    const { data: applications, error, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limitNum - 1);

    if (error && error.code !== 'PGRST103') {
      console.error('Supabase getArtistApplications error:', error);
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const enrichedApplications = await attachProfiles(applications || []);

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      applications: enrichedApplications,
      totalPages: Math.ceil((count || 0) / limitNum),
      currentPage: pageNum,
      totalApplications: count || 0
    });
  } catch (error) {
    console.error('Get applications error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching applications'
    });
  }
};

// @desc    Get single artist application
// @route   GET /api/admin/artists/applications/:id
// @access  Private (Admin)
exports.getArtistApplication = async (req, res) => {
  try {
    const { data: application, error } = await supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `)
      .eq('id', req.params.id)
      .single();

    if (error || !application) {
      return res.status(404).json({
        success: false,
        message: 'Application not found'
      });
    }

    const [enriched] = await attachProfiles([application]);

    res.status(200).json({
      success: true,
      application: enriched
    });
  } catch (error) {
    console.error('Get application error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching application'
    });
  }
};

// @desc    Approve artist application
// @route   PUT /api/admin/artists/applications/:id/approve
// @access  Private (Admin)
exports.approveArtistApplication = async (req, res) => {
  try {
    const { data: artist, error: fetchError } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchError || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Application not found'
      });
    }

    if (artist.application_status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `This application has already been ${artist.application_status}`
      });
    }

    // Update artist status
    const { data: updatedArtist, error: updateError } = await supabaseAdmin
      .from('artists')
      .update({
        application_status: 'approved',
        approved_at: new Date().toISOString(),
        approved_by: req.admin.id
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (updateError) {
      return res.status(400).json({
        success: false,
        message: updateError.message
      });
    }

    // Keep user_profiles.role as 'client' until the user explicitly clicks Accept on the approval prompt
    if (supabaseAdmin.auth?.admin?.updateUserById && artist.user_id) {
      try {
        let curMeta = {};
        if (supabaseAdmin.auth.admin.getUserById) {
          const { data: uData } = await supabaseAdmin.auth.admin.getUserById(artist.user_id);
          curMeta = uData?.user?.user_metadata || {};
        }
        await supabaseAdmin.auth.admin.updateUserById(artist.user_id, {
          user_metadata: {
            ...curMeta,
            artist_approval_status: 'pending',
            artist_activated: false,
            artist_approval_notified_at: new Date().toISOString()
          }
        });
      } catch (metaErr) {
        console.warn('Approval metadata update warning:', metaErr.message);
      }
    }

    if (artist.user_id) {
      try {
        const { readJson, writeJson, sanitizeKey } = require('../utils/appStore');
        const notifKey = `notifications/${sanitizeKey(artist.user_id)}.json`;
        const existing = await readJson(notifKey, { items: [] });
        const filtered = (existing.items || []).filter(item => item.type !== 'artist_approval');
        filtered.unshift({
          id: `approval_${artist.id}`,
          type: 'artist_approval',
          title: 'Artist Application Approved',
          body: 'Congratulations, your application as an artist has been approved. Choose whether or not to accept or decline.',
          action_status: 'pending',
          artist_id: artist.id,
          created_at: new Date().toISOString()
        });
        await writeJson(notifKey, { items: filtered });
      } catch (notifErr) {
        console.warn('Approval notification save warning:', notifErr.message);
      }
    }

    // Automatically initialize individual Artreva earnings wallet for approved artist
    const ledgerStore = require('../utils/ledgerStore');
    await ledgerStore.ensureArtistWallet(
      updatedArtist.id,
      artist.user_id,
      updatedArtist.artist_name || updatedArtist.account_name || '',
      updatedArtist.bank_name && updatedArtist.account_number
        ? {
            bankName: updatedArtist.bank_name,
            bankCode: '',
            accountNumber: updatedArtist.account_number,
            accountName: updatedArtist.account_name || ''
          }
        : null
    );

    await ledgerStore.appendAuditLog({
      action: 'artist_wallet_provisioned',
      actorId: req.admin?.id || req.user?.id || 'admin',
      actorRole: 'admin',
      artistId: updatedArtist.id
    });

    const subscriptionStore = require('../utils/subscriptionStore');
    const trialResult = await subscriptionStore.activateApprovalTrialOrDefault(
      updatedArtist.id,
      artist.user_id,
      req.admin?.id || req.user?.id || 'admin'
    );

    res.status(200).json({
      success: true,
      message: 'Artist application approved. Approval notification sent to user.',
      artist: updatedArtist,
      subscription: trialResult?.subscription || null,
      trialActivated: Boolean(trialResult?.activatedTrial)
    });
  } catch (error) {
    console.error('Approve application error:', error);
    res.status(500).json({
      success: false,
      message: 'Error approving application'
    });
  }
};

// @desc    Reject artist application
// @route   PUT /api/admin/artists/applications/:id/reject
// @access  Private (Admin)
exports.rejectArtistApplication = async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a rejection reason'
      });
    }

    const { data: artist, error: fetchError } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchError || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Application not found'
      });
    }

    if (artist.application_status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `This application has already been ${artist.application_status}`
      });
    }

    // Update artist status
    const { data: updatedArtist, error: updateError } = await supabaseAdmin
      .from('artists')
      .update({
        application_status: 'rejected',
        rejection_reason: reason
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (updateError) {
      return res.status(400).json({
        success: false,
        message: updateError.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Artist application rejected',
      artist: updatedArtist
    });
  } catch (error) {
    console.error('Reject application error:', error);
    res.status(500).json({
      success: false,
      message: 'Error rejecting application'
    });
  }
};

// @desc    Get dashboard statistics
// @route   GET /api/admin/stats
// @access  Private (Admin)
exports.getDashboardStats = async (req, res) => {
  try {
    const ledgerStore = require('../utils/ledgerStore');

    const [
      { data: profiles },
      { data: admins },
      { data: allArtists },
      { data: dbCommissions },
      storeCommissions,
      payments,
      settlements,
      safetyReports,
      messageIndex
    ] = await Promise.all([
      supabaseAdmin.from('user_profiles').select('id, role'),
      supabaseAdmin.from('admins').select('id'),
      supabaseAdmin.from('artists').select('*').order('created_at', { ascending: false }),
      supabaseAdmin.from('commissions').select('*').order('created_at', { ascending: false }),
      readJson('commissions/all.json', { items: [] }),
      ledgerStore.getAllPayments(),
      ledgerStore.getAllEscrows(),
      ledgerStore.getSafetyReports(),
      readJson(msgHelpers.INDEX_KEY, { conversations: [] })
    ]);

    const adminIds = new Set((admins || []).map(a => a.id));
    let prefetchedAuthUsers = null;
    let totalUsers = (profiles || []).filter(p => !adminIds.has(p.id)).length;
    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        prefetchedAuthUsers = usersData?.users || [];
        const authNonAdminIds = new Set(
          prefetchedAuthUsers.filter(u => !adminIds.has(u.id)).map(u => u.id)
        );
        (profiles || []).forEach(p => {
          if (!adminIds.has(p.id)) authNonAdminIds.add(p.id);
        });
        totalUsers = authNonAdminIds.size;
      } catch (_err) {}
    }

    const artistsList = Array.isArray(allArtists) ? allArtists : [];
    const approvedArtists = artistsList.filter(a => a.application_status === 'approved').length;
    const pendingApplications = artistsList.filter(a => a.application_status === 'pending').length;
    const rejectedApplications = artistsList.filter(a => a.application_status === 'rejected').length;
    const totalApplications = artistsList.length;

    const mergedCommMap = new Map();
    for (const c of (dbCommissions || [])) mergedCommMap.set(String(c.id), c);
    for (const c of (Array.isArray(storeCommissions?.items) ? storeCommissions.items : [])) {
      mergedCommMap.set(String(c.id), { ...(mergedCommMap.get(String(c.id)) || {}), ...c });
    }
    const allCommissions = Array.from(mergedCommMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );
    const activeCommissions = allCommissions.filter(c =>
      ['accepted', 'in-progress', 'paid'].includes(String(c.status || '').toLowerCase())
    ).length;

    const confirmedPayments = (payments || []).filter(p => p.status === 'confirmed');
    const grossPaymentsNgn = confirmedPayments.reduce((sum, p) => sum + Number(p.amountNgn || 0), 0);
    const totalRevenue = (settlements || [])
      .filter(s => s.status === 'eligible_for_payout' || s.status === 'released')
      .reduce((sum, s) => sum + Number(s.commissionAmountNgn || 0), 0);

    const openReportsCount = (safetyReports || []).filter(
      r => r.status === 'pending_review' || r.status === 'investigating'
    ).length;

    const adminId = req.admin?.id || req.user?.id;
    const unreadMessages = (messageIndex?.conversations || []).reduce((sum, c) => {
      if (!Array.isArray(c.participants) || !c.participants.includes(adminId)) return sum;
      return sum + Number((c.unreadBy && c.unreadBy[adminId]) || 0);
    }, 0);

    const enrichedRecent = await attachProfiles(artistsList.slice(0, 10), prefetchedAuthUsers);

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      stats: {
        totalUsers,
        totalArtists: approvedArtists,
        approvedArtists,
        pendingApplications,
        rejectedApplications,
        totalApplications,
        totalCommissions: allCommissions.length,
        activeCommissions,
        totalRevenue,
        grossPaymentsNgn,
        openReportsCount,
        unreadMessages
      },
      recentApplications: enrichedRecent,
      recentCommissions: allCommissions.slice(0, 10)
    });
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching dashboard statistics'
    });
  }
};

// @desc    Get all regular users (Auth + user_profiles merged, excluding admins)
// @route   GET /api/admin/users
// @access  Private (Admin)
exports.getAllUsers = async (req, res) => {
  try {
    const { page = 1, limit = 100, role, status } = req.query;
    const parsedLimit = Math.max(1, parseInt(limit, 10) || 100);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const offset = (parsedPage - 1) * parsedLimit;

    const [{ data: profiles }, { data: admins }, { data: artists }] = await Promise.all([
      supabaseAdmin.from('user_profiles').select('*').order('created_at', { ascending: false }),
      supabaseAdmin.from('admins').select('id'),
      supabaseAdmin.from('artists').select('user_id, application_status')
    ]);

    const adminIds = new Set((admins || []).map(a => a.id));
    const profileMap = new Map((profiles || []).map(p => [p.id, p]));
    const artistMap = new Map((artists || []).map(a => [a.user_id, a]));

    let authUsers = [];
    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        authUsers = usersData?.users || [];
      } catch (_e) {}
    }

    const combinedMap = new Map();

    for (const u of authUsers) {
      if (adminIds.has(u.id)) continue;
      const prof = profileMap.get(u.id);
      const artist = artistMap.get(u.id);
      const metaStatus = u.user_metadata?.account_status;
      const isBanned = u.banned_until && new Date(u.banned_until) > new Date();
      const computedStatus = metaStatus || (isBanned ? 'suspended' : 'active');
      const computedRole = prof?.role || (artist?.application_status === 'approved' ? 'artist' : 'client');

      combinedMap.set(u.id, {
        id: u.id,
        full_name: prof?.full_name || u.user_metadata?.full_name || (u.email ? u.email.split('@')[0] : 'User'),
        email: u.email || prof?.email || '',
        role: computedRole,
        status: computedStatus,
        email_confirmed: Boolean(u.email_confirmed_at),
        created_at: prof?.created_at || u.created_at
      });
    }

    // Include any profile rows not returned by listUsers (e.g. mock or legacy rows)
    for (const prof of (profiles || [])) {
      if (adminIds.has(prof.id) || combinedMap.has(prof.id)) continue;
      const artist = artistMap.get(prof.id);
      combinedMap.set(prof.id, {
        id: prof.id,
        full_name: prof.full_name || 'User',
        email: prof.email || '',
        role: prof.role || (artist?.application_status === 'approved' ? 'artist' : 'client'),
        status: prof.status || 'active',
        email_confirmed: true,
        created_at: prof.created_at
      });
    }

    let users = Array.from(combinedMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );

    if (role && role !== 'all') {
      users = users.filter(u => u.role === role);
    }
    if (status && status !== 'all') {
      users = users.filter(u => u.status === status);
    }

    const totalUsers = users.length;
    const pagedUsers = users.slice(offset, offset + parsedLimit);

    res.status(200).json({
      success: true,
      users: pagedUsers,
      totalPages: Math.ceil(totalUsers / parsedLimit),
      currentPage: parsedPage,
      totalUsers
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching users'
    });
  }
};

// @desc    Update user account status (active, suspended, deactivated)
// @route   PUT /api/admin/users/:id/status
// @access  Private (Admin)
exports.updateUserStatus = async (req, res) => {
  try {
    const userId = req.params.id;
    const requestedStatus = (req.body?.status || '').toLowerCase();

    // Never modify an admin account from regular user controls
    const { data: adminRecord } = await supabaseAdmin
      .from('admins')
      .select('id')
      .eq('id', userId)
      .single();

    if (adminRecord) {
      return res.status(403).json({
        success: false,
        message: 'Cannot modify an administrator account here. Manage admins in Settings → Team access.'
      });
    }

    let existingUser = null;
    if (supabaseAdmin.auth?.admin?.getUserById) {
      const { data } = await supabaseAdmin.auth.admin.getUserById(userId).catch(() => ({ data: null }));
      existingUser = data?.user || null;
    } else if (supabaseAdmin.auth?.admin?.listUsers) {
      const { data } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      existingUser = (data?.users || []).find(u => u.id === userId) || null;
    }

    if (!existingUser) {
      return res.status(404).json({
        success: false,
        message: 'User account not found'
      });
    }

    const currentStatus = existingUser.user_metadata?.account_status ||
      (existingUser.banned_until && new Date(existingUser.banned_until) > new Date() ? 'suspended' : 'active');

    const nextStatus = ['active', 'suspended', 'deactivated'].includes(requestedStatus)
      ? requestedStatus
      : (currentStatus === 'active' ? 'suspended' : 'active');

    const banDuration = nextStatus === 'active' ? 'none' : '876000h';

    const { data: updatedData, error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: banDuration,
      user_metadata: {
        ...(existingUser.user_metadata || {}),
        account_status: nextStatus
      }
    });

    if (updateError) {
      return res.status(400).json({
        success: false,
        message: updateError.message || 'Failed to update user status'
      });
    }

    const actionVerb = nextStatus === 'active'
      ? 'reactivated'
      : nextStatus === 'deactivated'
        ? 'deactivated'
        : 'suspended';

    res.status(200).json({
      success: true,
      message: `User account ${actionVerb} successfully`,
      user: {
        id: updatedData?.user?.id || userId,
        status: nextStatus
      }
    });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating user status'
    });
  }
};

// @desc    Toggle user status (legacy endpoint)
// @route   PUT /api/admin/users/:id/toggle-status
// @access  Private (Admin)
exports.toggleUserStatus = exports.updateUserStatus;

// @desc    Permanently delete a regular user account
// @route   DELETE /api/admin/users/:id
// @access  Private (Admin)
exports.deleteUser = async (req, res) => {
  try {
    const userId = req.params.id;

    if (req.user?.id === userId || req.admin?.id === userId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own signed-in admin account here.'
      });
    }

    const { data: adminRecord } = await supabaseAdmin
      .from('admins')
      .select('id')
      .eq('id', userId)
      .single();

    if (adminRecord) {
      return res.status(403).json({
        success: false,
        message: 'Cannot delete an administrator account here. Manage admins in Settings → Team access.'
      });
    }

    // Remove dependent rows cleanly in case mock mode or constraints apply
    await supabaseAdmin.from('artists').delete().eq('user_id', userId);
    await supabaseAdmin.from('user_profiles').delete().eq('id', userId);

    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteError) {
      return res.status(400).json({
        success: false,
        message: deleteError.message || 'Failed to delete user account'
      });
    }

    res.status(200).json({
      success: true,
      message: 'User account deleted permanently'
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting user account'
    });
  }
};

function extractBucketObject(url, bucketName) {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
}

// @desc    Admin adds a portfolio/gallery image for an artist
// @route   POST /api/admin/artists/:id/portfolio
// @access  Private (Admin)
exports.addArtistPortfolioFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select an image file' });
    }

    const artistId = req.params.id;
    const { data: artist } = await supabaseAdmin
      .from('artists')
      .select('id, user_id')
      .eq('id', artistId)
      .single();

    if (!artist) {
      return res.status(404).json({ success: false, message: 'Artist not found' });
    }

    const isVideo = req.file.mimetype?.startsWith('video/');
    const ext = path.extname(req.file.originalname || '').toLowerCase() || (isVideo ? '.mp4' : '.jpg');
    const objectPath = `${artist.user_id || artistId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    let fileUrl = '';

    if (isSupabaseConfigured) {
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(objectPath, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false,
          cacheControl: '0'
        });

      if (uploadError) {
        return res.status(400).json({ success: false, message: uploadError.message });
      }
      const { data: urlData } = supabaseAdmin.storage.from('portfolios').getPublicUrl(objectPath);
      fileUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    } else {
      fileUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    }

    const { data: created, error: insertError } = await supabaseAdmin
      .from('portfolio_files')
      .insert({
        artist_id: artistId,
        file_path: fileUrl,
        file_type: isVideo ? 'video' : 'image',
        file_size: req.file.size || 0
      })
      .select()
      .single();

    if (insertError) {
      return res.status(400).json({ success: false, message: insertError.message });
    }

    res.status(201).json({
      success: true,
      message: 'Artist portfolio image added successfully',
      file: created
    });
  } catch (error) {
    console.error('Admin add artist portfolio error:', error);
    res.status(500).json({ success: false, message: 'Error adding portfolio image' });
  }
};

// @desc    Admin replaces an artist's portfolio/gallery image
// @route   PUT /api/admin/artists/:id/portfolio/:fileId
// @access  Private (Admin)
exports.replaceArtistPortfolioFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please choose a replacement image file' });
    }

    const { id: artistId, fileId } = req.params;
    const isVideo = req.file.mimetype?.startsWith('video/');
    const ext = path.extname(req.file.originalname || '').toLowerCase() || (isVideo ? '.mp4' : '.jpg');

    // Handle files stored directly in Supabase 'works' bucket (id starts with 'work-')
    if (fileId.startsWith('work-')) {
      const oldWorkName = fileId.slice(5);
      const newWorkName = `work_${artistId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;

      if (isSupabaseConfigured) {
        const { error: uploadErr } = await supabaseAdmin.storage
          .from('works')
          .upload(newWorkName, req.file.buffer, {
            contentType: req.file.mimetype,
            upsert: false,
            cacheControl: '0'
          });
        if (uploadErr) {
          return res.status(400).json({ success: false, message: uploadErr.message });
        }
        await supabaseAdmin.storage.from('works').remove([oldWorkName]).catch(() => {});
        const { data: urlData } = supabaseAdmin.storage.from('works').getPublicUrl(newWorkName);
        return res.status(200).json({
          success: true,
          message: 'Artist work image replaced successfully',
          file: {
            id: `work-${newWorkName}`,
            artist_id: artistId,
            file_path: `${urlData.publicUrl}?v=${Date.now()}`,
            file_type: isVideo ? 'video' : 'image'
          }
        });
      }
    }

    const { data: existing, error: findErr } = await supabaseAdmin
      .from('portfolio_files')
      .select('*')
      .eq('id', fileId)
      .eq('artist_id', artistId)
      .single();

    if (findErr || !existing) {
      return res.status(404).json({ success: false, message: 'Portfolio file not found' });
    }

    const objectPath = `${artistId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    let nextUrl = '';

    if (isSupabaseConfigured) {
      const { error: uploadErr } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(objectPath, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false,
          cacheControl: '0'
        });

      if (uploadErr) {
        return res.status(400).json({ success: false, message: uploadErr.message });
      }

      const oldObj = extractBucketObject(existing.file_path, 'portfolios');
      if (oldObj && oldObj !== objectPath) {
        await supabaseAdmin.storage.from('portfolios').remove([oldObj]).catch(() => {});
      }

      const { data: urlData } = supabaseAdmin.storage.from('portfolios').getPublicUrl(objectPath);
      nextUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    } else {
      nextUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('portfolio_files')
      .update({
        file_path: nextUrl,
        file_type: isVideo ? 'video' : 'image',
        file_size: req.file.size || 0
      })
      .eq('id', fileId)
      .select()
      .single();

    if (updateErr) {
      return res.status(400).json({ success: false, message: updateErr.message });
    }

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      message: 'Portfolio image replaced successfully',
      file: updated
    });
  } catch (error) {
    console.error('Admin replace artist portfolio error:', error);
    res.status(500).json({ success: false, message: 'Error replacing portfolio image' });
  }
};

// @desc    Admin deletes an artist's portfolio/gallery image
// @route   DELETE /api/admin/artists/:id/portfolio/:fileId
// @access  Private (Admin)
exports.deleteArtistPortfolioFile = async (req, res) => {
  try {
    const { id: artistId, fileId } = req.params;

    if (fileId.startsWith('work-') && isSupabaseConfigured) {
      const objName = fileId.slice(5);
      const { error: rmErr } = await supabaseAdmin.storage.from('works').remove([objName]);
      if (rmErr) {
        return res.status(400).json({ success: false, message: rmErr.message || 'Failed to delete work image' });
      }
      await deleteWorkMetaEntry(artistId, fileId);
      res.set('Cache-Control', 'no-store');
      return res.status(200).json({ success: true, message: 'Artist work removed successfully' });
    }

    const { data: existing } = await supabaseAdmin
      .from('portfolio_files')
      .select('*')
      .eq('id', fileId)
      .eq('artist_id', artistId)
      .single();

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Portfolio file not found' });
    }

    const { error: deleteErr } = await supabaseAdmin.from('portfolio_files').delete().eq('id', fileId);
    if (deleteErr) {
      return res.status(400).json({ success: false, message: deleteErr.message || 'Failed to delete portfolio image' });
    }
    await deleteWorkMetaEntry(artistId, fileId);

    const oldObj = extractBucketObject(existing.file_path, 'portfolios');
    if (isSupabaseConfigured && oldObj) {
      const { error: storageErr } = await supabaseAdmin.storage.from('portfolios').remove([oldObj]);
      if (storageErr) {
        console.warn('Portfolio storage cleanup warning:', storageErr.message);
      }
    }

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      message: 'Portfolio image deleted successfully'
    });
  } catch (error) {
    console.error('Admin delete artist portfolio error:', error);
    res.status(500).json({ success: false, message: 'Error deleting portfolio image' });
  }
};

// @desc    Get all artists available for Admin direct messaging
// @route   GET /api/admin/messages/artists
// @access  Private (Admin)
exports.getArtistsForMessaging = async (req, res) => {
  try {
    const [{ data: artists }, { data: profiles }] = await Promise.all([
      supabaseAdmin.from('artists').select('id, user_id, account_name, application_status, specialties, state, phone_number, created_at').order('created_at', { ascending: false }),
      supabaseAdmin.from('user_profiles').select('id, full_name, role')
    ]);

    const profileMap = new Map((profiles || []).map(p => [p.id, p]));
    const emailMap = new Map();
    const avatarMap = new Map();

    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        (data?.users || []).forEach(u => {
          emailMap.set(u.id, u.email || '');
          avatarMap.set(u.id, u.user_metadata?.avatar_url || '');
        });
      } catch (_err) {}
    }

    const list = (artists || [])
      .filter(a => a.user_id)
      .map(a => {
        const prof = profileMap.get(a.user_id);
        return {
          id: a.user_id,
          artistId: a.id,
          fullName: prof?.full_name || a.account_name || 'Artist',
          email: emailMap.get(a.user_id) || '',
          avatarUrl: avatarMap.get(a.user_id) || '',
          specialties: Array.isArray(a.specialties) ? a.specialties : [],
          state: a.state || '',
          phoneNumber: a.phone_number || '',
          applicationStatus: a.application_status || 'pending',
          isApprovedArtist: a.application_status === 'approved'
        };
      });

    res.status(200).json({
      success: true,
      artists: list
    });
  } catch (error) {
    console.error('Admin get artists for messaging error:', error);
    res.status(500).json({ success: false, message: 'Error loading artists' });
  }
};

// @desc    Get Admin direct message conversations
// @route   GET /api/admin/messages/conversations
// @access  Private (Admin)
exports.getAdminConversations = async (req, res) => {
  try {
    const adminId = req.admin.id;
    const [{ directory }, index] = await Promise.all([
      msgHelpers.getAllUsersDirectory(),
      readJson(msgHelpers.INDEX_KEY, { conversations: [] })
    ]);

    const convos = (index.conversations || [])
      .filter(c => Array.isArray(c.participants) && c.participants.includes(adminId))
      .map(c => {
        const partnerId = c.participants.find(p => p !== adminId) || adminId;
        const partner = directory.get(partnerId) || {
          id: partnerId,
          fullName: 'Artreva Artist',
          role: 'artist',
          avatarUrl: ''
        };
        const unreadCount = (c.unreadBy && c.unreadBy[adminId]) || 0;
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
      adminId,
      conversations: convos
    });
  } catch (error) {
    console.error('Admin get conversations error:', error);
    res.status(500).json({ success: false, message: 'Error loading admin conversations' });
  }
};

// @desc    Get two-way message thread between Admin and an artist/user
// @route   GET /api/admin/messages/thread/:artistUserId
// @access  Private (Admin)
exports.getAdminThread = async (req, res) => {
  try {
    const adminId = req.admin.id;
    const rawTargetId = req.params.artistUserId;
    if (!rawTargetId) {
      return res.status(400).json({ success: false, message: 'Invalid recipient' });
    }

    const directoryCtx = await msgHelpers.getAllUsersDirectory();
    const partner = await msgHelpers.resolvePartnerRecord(rawTargetId, directoryCtx);
    if (!partner) {
      return res.status(404).json({ success: false, message: 'Artist account not found' });
    }

    const partnerUserId = partner.id;
    const threadKey = msgHelpers.getThreadKey(adminId, partnerUserId);
    const threadData = await readJson(threadKey, { messages: [] });
    let changed = false;

    const messages = (threadData.messages || []).map(m => {
      if (m.recipientId === adminId && !m.read) {
        changed = true;
        return { ...m, read: true };
      }
      return m;
    });

    if (changed) {
      await writeJson(threadKey, { messages });
      const index = await readJson(msgHelpers.INDEX_KEY, { conversations: [] });
      const participantsKey = [adminId, partnerUserId].sort().join('__');
      const convIdx = (index.conversations || []).findIndex(c => c.key === participantsKey);
      if (convIdx !== -1 && index.conversations[convIdx].unreadBy) {
        index.conversations[convIdx].unreadBy[adminId] = 0;
        await writeJson(msgHelpers.INDEX_KEY, index);
      }
    }

    res.status(200).json({
      success: true,
      adminId,
      partner,
      messages
    });
  } catch (error) {
    console.error('Admin get thread error:', error);
    res.status(500).json({ success: false, message: 'Error loading conversation' });
  }
};

// @desc    Admin sends a direct message to an individual artist (complaint / personal info)
// @route   POST /api/admin/messages
// @access  Private (Admin)
exports.sendAdminMessage = async (req, res) => {
  try {
    const adminId = req.admin.id;
    const rawRecipientId = String(req.body?.recipientId || '').trim();
    const content = String(req.body?.content ?? req.body?.message ?? '').trim();

    if (!rawRecipientId) {
      return res.status(400).json({ success: false, message: 'Please select an artist to message' });
    }
    if (!content) {
      return res.status(400).json({ success: false, message: 'Message cannot be empty' });
    }
    if (content.length > 2000) {
      return res.status(400).json({ success: false, message: 'Message cannot exceed 2000 characters' });
    }

    const directoryCtx = await msgHelpers.getAllUsersDirectory();
    const recipient = await msgHelpers.resolvePartnerRecord(rawRecipientId, directoryCtx);
    if (!recipient) {
      return res.status(404).json({ success: false, message: 'Artist account not found' });
    }

    if (recipient.id === adminId) {
      return res.status(400).json({ success: false, message: 'Cannot send message to your own admin account' });
    }

    const newMessage = await msgHelpers.appendDirectMessage({
      senderId: adminId,
      recipientId: recipient.id,
      content
    });

    res.status(201).json({
      success: true,
      message: newMessage
    });
  } catch (error) {
    console.error('Admin send message error:', error);
    res.status(500).json({ success: false, message: 'Error sending direct message' });
  }
};

// @desc    Get all admin announcements
// @route   GET /api/admin/announcements
// @access  Private (Admin)
exports.getAnnouncements = async (req, res) => {
  try {
    const store = await readJson(msgHelpers.ANNOUNCEMENTS_KEY, { items: [] });
    const items = Array.isArray(store?.items) ? store.items : [];
    items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    res.status(200).json({
      success: true,
      announcements: items
    });
  } catch (error) {
    console.error('Get announcements error:', error);
    res.status(500).json({ success: false, message: 'Error loading announcements' });
  }
};

// @desc    Create a targeted announcement (Artists only, General/All, or Clients only)
// @route   POST /api/admin/announcements
// @access  Private (Admin)
exports.createAnnouncement = async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    const rawAudience = String(req.body?.audience || 'all').trim().toLowerCase();
    const audience = ['artists', 'all', 'clients'].includes(rawAudience) ? rawAudience : 'all';

    if (!title || !message) {
      return res.status(400).json({
        success: false,
        message: 'Title and message are required'
      });
    }

    const announcement = {
      id: crypto.randomUUID(),
      title: title.slice(0, 140),
      audience,
      message: message.slice(0, 2000),
      createdBy: req.admin.id,
      createdByName: req.admin.fullName || 'Admin',
      createdAt: new Date().toISOString()
    };

    const store = await readJson(msgHelpers.ANNOUNCEMENTS_KEY, { items: [] });
    const nextItems = [announcement, ...(Array.isArray(store?.items) ? store.items : [])];
    await writeJson(msgHelpers.ANNOUNCEMENTS_KEY, { items: nextItems });

    // Deliver notification entry to target accounts in appStore
    try {
      const { directory } = await msgHelpers.getAllUsersDirectory();
      const targetUsers = Array.from(directory.values()).filter(u => {
        if (u.isAdmin) return false;
        if (audience === 'artists') return u.role === 'artist' || u.isApprovedArtist;
        if (audience === 'clients') return u.role !== 'artist' && !u.isApprovedArtist;
        return true;
      });

      await Promise.all(
        targetUsers.map(async u => {
          const notifKey = `notifications/${sanitizeKey(u.id)}.json`;
          const cur = await readJson(notifKey, { items: [] });
          const curItems = Array.isArray(cur?.items) ? cur.items : [];
          curItems.unshift({
            id: `ann_${announcement.id}`,
            type: audience === 'artists' ? 'artist_announcement' : 'general_announcement',
            audience,
            title: announcement.title,
            body: announcement.message,
            created_at: announcement.createdAt
          });
          await writeJson(notifKey, {
            ...(cur || {}),
            items: curItems.slice(0, 100)
          });
        })
      );
    } catch (deliverErr) {
      console.warn('Announcement delivery warning:', deliverErr.message);
    }

    res.status(201).json({
      success: true,
      message: audience === 'artists'
        ? 'Announcement sent to artists only.'
        : audience === 'clients'
          ? 'Announcement sent to users only.'
          : 'General announcement sent to all users and artists.',
      announcement
    });
  } catch (error) {
    console.error('Create announcement error:', error);
    res.status(500).json({ success: false, message: 'Error creating announcement' });
  }
};

// @desc    Delete an announcement
// @route   DELETE /api/admin/announcements/:id
// @access  Private (Admin)
exports.deleteAnnouncement = async (req, res) => {
  try {
    const annId = req.params.id;
    const store = await readJson(msgHelpers.ANNOUNCEMENTS_KEY, { items: [] });
    const items = Array.isArray(store?.items) ? store.items : [];
    const filtered = items.filter(a => a.id !== annId);
    await writeJson(msgHelpers.ANNOUNCEMENTS_KEY, { items: filtered });

    res.status(200).json({
      success: true,
      message: 'Announcement deleted'
    });
  } catch (error) {
    console.error('Delete announcement error:', error);
    res.status(500).json({ success: false, message: 'Error deleting announcement' });
  }
};
