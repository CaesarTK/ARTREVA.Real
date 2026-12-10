const path = require('path');
const crypto = require('crypto');
const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

async function attachProfiles(artists) {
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

    if (supabaseAdmin.auth?.admin?.listUsers) {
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

  return artists.map(artist => {
    const prof = profileMap.get(artist.user_id);
    const existing = artist.user_profiles;
    const fullName = existing?.full_name || prof?.full_name || artist.account_name || 'Artist Applicant';
    const email = existing?.email || prof?.email || emailMap.get(artist.user_id) || '';
    const avatarUrl = existing?.avatar_url || avatarMap.get(artist.user_id) || '';

    const dbFiles = Array.isArray(artist.portfolio_files) ? artist.portfolio_files : [];
    const seenUrls = new Set(dbFiles.map(f => (f.file_path || '').split('?')[0]));
    const bucketWorks = worksFiles
      .filter(f => f.name && f.name.startsWith(`work_${artist.id}_`))
      .map(f => {
        const { data: urlData } = supabaseAdmin.storage.from('works').getPublicUrl(f.name);
        return {
          id: `work-${f.name}`,
          artist_id: artist.id,
          file_path: urlData?.publicUrl || '',
          file_type: /\.(mp4|mov|avi|mkv)$/i.test(f.name) ? 'video' : 'image',
          file_size: f.metadata?.size || 0,
          created_at: f.created_at || artist.created_at
        };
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

    res.status(200).json({
      success: true,
      message: 'Artist application approved. Approval notification sent to user.',
      artist: updatedArtist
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
    // Get counts using Supabase
    const { count: totalUsers } = await supabaseAdmin
      .from('user_profiles')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'client');

    const { count: totalArtists } = await supabaseAdmin
      .from('artists')
      .select('*', { count: 'exact', head: true })
      .eq('application_status', 'approved');

    const { count: pendingApplications } = await supabaseAdmin
      .from('artists')
      .select('*', { count: 'exact', head: true })
      .eq('application_status', 'pending');

    const { count: totalCommissions } = await supabaseAdmin
      .from('commissions')
      .select('*', { count: 'exact', head: true });

    const { count: activeCommissions } = await supabaseAdmin
      .from('commissions')
      .select('*', { count: 'exact', head: true })
      .in('status', ['accepted', 'in-progress']);

    // Get recent applications
    const { data: recentApplications } = await supabaseAdmin
      .from('artists')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10);

    const enrichedRecent = await attachProfiles(recentApplications || []);

    // Get recent commissions
    const { data: recentCommissions } = await supabaseAdmin
      .from('commissions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10);

    res.status(200).json({
      success: true,
      stats: {
        totalUsers: totalUsers || 0,
        totalArtists: totalArtists || 0,
        pendingApplications: pendingApplications || 0,
        totalCommissions: totalCommissions || 0,
        activeCommissions: activeCommissions || 0,
        totalRevenue: 0 // Placeholder
      },
      recentApplications: enrichedRecent,
      recentCommissions: recentCommissions || []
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
