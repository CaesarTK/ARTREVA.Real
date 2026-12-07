const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

async function attachProfiles(artists) {
  if (!Array.isArray(artists) || artists.length === 0) return artists || [];

  const userIds = [...new Set(artists.map(a => a.user_id).filter(Boolean))];
  const profileMap = new Map();
  const authUserMap = new Map();

  if (userIds.length > 0) {
    const { data: profiles } = await supabaseAdmin
      .from('user_profiles')
      .select('*')
      .in('id', userIds);

    (profiles || []).forEach(p => profileMap.set(p.id, p));

    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        (usersData?.users || []).forEach(u => {
          authUserMap.set(u.id, u);
        });
      } catch (_e) {}
    }
  }

  return artists.map(artist => {
    const prof = profileMap.get(artist.user_id);
    const authUser = authUserMap.get(artist.user_id);
    const existing = artist.user_profiles;
    const fullName = existing?.full_name || prof?.full_name || artist.account_name || 'Artist Applicant';
    const email = existing?.email || prof?.email || authUser?.email || '';

    const metaStatus = authUser?.user_metadata?.account_status;
    const isBanned = authUser?.banned_until && new Date(authUser.banned_until) > new Date();
    const userStatus = metaStatus || (isBanned ? 'suspended' : (prof?.status || null));
    const accountStatus = artist.account_status || userStatus || (artist.is_available === false ? 'suspended' : 'active');

    return {
      ...artist,
      account_status: accountStatus,
      user_status: userStatus || accountStatus,
      user_profiles: {
        full_name: fullName,
        email
      }
    };
  });
}

// @desc    Get all artist applications
// @route   GET /api/admin/artists/applications
// @access  Private (Admin)
exports.getArtistApplications = async (req, res) => {
  try {
    const { status = 'pending', page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let query = supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `, { count: 'exact' });

    if (status !== 'all') {
      query = query.eq('application_status', status);
    }

    const { data: applications, error, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const enrichedApplications = await attachProfiles(applications || []);

    res.status(200).json({
      success: true,
      applications: enrichedApplications,
      totalPages: Math.ceil((count || 0) / limit),
      currentPage: parseInt(page),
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

    // Update artist status (wait for user to accept update in Messages)
    const { data: updatedArtist, error: updateError } = await supabaseAdmin
      .from('artists')
      .update({
        application_status: 'approved',
        artist_activated: false,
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

    // Send approval message so user can accept the update to switch to their Artist Page
    await supabaseAdmin.from('messages').insert({
      recipient_id: artist.user_id,
      recipient_name: artist.artist_name || artist.account_name || 'Artist',
      sender_id: req.admin.id,
      sender_name: 'Artreva Team',
      type: 'artist_approval',
      title: 'Artist Application Approved!',
      body: 'Congratulations! Your artist application has been approved. Accept this update to switch your profile to your Artist Page, where you can post artworks (with categories, sizes, and descriptions) and view client messages and commission requests.',
      metadata: {
        artistId: artist.id
      },
      action_status: 'pending',
      is_read: false
    });

    res.status(200).json({
      success: true,
      message: 'Artist application approved! An approval message has been sent to the user.',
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

// @desc    Suspend, deactivate, or reactivate an artist account
// @route   PUT /api/admin/artists/:id/status
// @access  Private (Admin)
exports.updateArtistStatus = async (req, res) => {
  try {
    const artistId = req.params.id;
    const requestedStatus = (req.body?.status || '').toLowerCase();

    if (!['active', 'suspended', 'deactivated'].includes(requestedStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be active, suspended, or deactivated'
      });
    }

    const { data: artist, error: fetchError } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('id', artistId)
      .single();

    if (fetchError || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist account not found'
      });
    }

    const isRestoring = requestedStatus === 'active';

    // Sync linked user auth & profile unless linked to an admin account
    if (artist.user_id) {
      const { data: adminRecord } = await supabaseAdmin
        .from('admins')
        .select('id')
        .eq('id', artist.user_id)
        .single();

      if (!adminRecord && supabaseAdmin.auth?.admin) {
        let existingUser = null;
        if (supabaseAdmin.auth.admin.getUserById) {
          const { data } = await supabaseAdmin.auth.admin.getUserById(artist.user_id).catch(() => ({ data: null }));
          existingUser = data?.user || null;
        }
        if (existingUser && supabaseAdmin.auth.admin.updateUserById) {
          await supabaseAdmin.auth.admin.updateUserById(artist.user_id, {
            ban_duration: isRestoring ? 'none' : '876000h',
            user_metadata: {
              ...(existingUser.user_metadata || {}),
              account_status: requestedStatus
            }
          });
        }
        try {
          await supabaseAdmin
            .from('user_profiles')
            .update({ status: requestedStatus })
            .eq('id', artist.user_id);
        } catch (_e) {}
      }
    }

    let { data: updatedArtist, error: updateError } = await supabaseAdmin
      .from('artists')
      .update({
        account_status: requestedStatus,
        is_available: isRestoring
      })
      .eq('id', artistId)
      .select()
      .single();

    if (updateError && isSupabaseConfigured) {
      const retry = await supabaseAdmin
        .from('artists')
        .update({ is_available: isRestoring })
        .eq('id', artistId)
        .select()
        .single();
      updatedArtist = retry.data;
      updateError = retry.error;
    }

    if (updateError) {
      return res.status(400).json({
        success: false,
        message: updateError.message || 'Failed to update artist status'
      });
    }

    const actionVerb = isRestoring
      ? 'reactivated'
      : requestedStatus === 'deactivated'
        ? 'deactivated'
        : 'suspended';

    res.status(200).json({
      success: true,
      message: `Artist account ${actionVerb} successfully`,
      artist: updatedArtist
    });
  } catch (error) {
    console.error('Update artist status error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating artist account status'
    });
  }
};

// @desc    Permanently delete an artist account and its portfolio/works
// @route   DELETE /api/admin/artists/:id
// @access  Private (Admin)
exports.deleteArtistAccount = async (req, res) => {
  try {
    const artistId = req.params.id;

    const { data: artist, error: fetchError } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('id', artistId)
      .single();

    if (fetchError || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist account not found'
      });
    }

    const userId = artist.user_id;
    let isAdminUser = false;
    if (userId) {
      const { data: adminRecord } = await supabaseAdmin
        .from('admins')
        .select('id')
        .eq('id', userId)
        .single();
      isAdminUser = Boolean(adminRecord);
    }

    // Remove dependent artist records
    await supabaseAdmin.from('portfolio_files').delete().eq('artist_id', artistId);
    await supabaseAdmin.from('artworks').delete().eq('artist_id', artistId);
    await supabaseAdmin.from('commissions').delete().eq('artist_id', artistId);
    await supabaseAdmin.from('artists').delete().eq('id', artistId);

    if (userId && !isAdminUser) {
      await supabaseAdmin.from('commissions').delete().eq('client_id', userId);
      await supabaseAdmin.from('messages').delete().eq('recipient_id', userId);
      await supabaseAdmin.from('messages').delete().eq('sender_id', userId);
      await supabaseAdmin.from('user_profiles').delete().eq('id', userId);
      if (supabaseAdmin.auth?.admin?.deleteUser) {
        await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      }
    }

    res.status(200).json({
      success: true,
      message: 'Artist account deleted permanently'
    });
  } catch (error) {
    console.error('Delete artist error:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting artist account'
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

    const { data: profileRecord } = await supabaseAdmin
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (!existingUser && !profileRecord) {
      return res.status(404).json({
        success: false,
        message: 'User account not found'
      });
    }

    const currentStatus = existingUser?.user_metadata?.account_status ||
      profileRecord?.status ||
      (existingUser?.banned_until && new Date(existingUser.banned_until) > new Date() ? 'suspended' : 'active');

    const nextStatus = ['active', 'suspended', 'deactivated'].includes(requestedStatus)
      ? requestedStatus
      : (currentStatus === 'active' ? 'suspended' : 'active');

    const isRestoring = nextStatus === 'active';
    const banDuration = isRestoring ? 'none' : '876000h';

    let updatedUserId = userId;
    if (existingUser && supabaseAdmin.auth?.admin?.updateUserById) {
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
      updatedUserId = updatedData?.user?.id || userId;
    }

    if (profileRecord) {
      try {
        await supabaseAdmin
          .from('user_profiles')
          .update({ status: nextStatus })
          .eq('id', userId);
      } catch (_e) {}
    }

    // Also sync any linked artist record so suspended/deactivated artist users disappear from public listings
    try {
      const { error: artistSyncErr } = await supabaseAdmin
        .from('artists')
        .update({
          account_status: nextStatus,
          is_available: isRestoring
        })
        .eq('user_id', userId);
      if (artistSyncErr && isSupabaseConfigured) {
        await supabaseAdmin
          .from('artists')
          .update({ is_available: isRestoring })
          .eq('user_id', userId);
      }
    } catch (_e) {}

    const actionVerb = nextStatus === 'active'
      ? 'reactivated'
      : nextStatus === 'deactivated'
        ? 'deactivated'
        : 'suspended';

    res.status(200).json({
      success: true,
      message: `User account ${actionVerb} successfully`,
      user: {
        id: updatedUserId,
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

    // Remove dependent rows cleanly before deleting user profile & auth user
    const { data: userArtists } = await supabaseAdmin
      .from('artists')
      .select('id')
      .eq('user_id', userId);

    for (const art of (userArtists || [])) {
      await supabaseAdmin.from('portfolio_files').delete().eq('artist_id', art.id);
      await supabaseAdmin.from('artworks').delete().eq('artist_id', art.id);
      await supabaseAdmin.from('commissions').delete().eq('artist_id', art.id);
    }

    await supabaseAdmin.from('commissions').delete().eq('client_id', userId);
    await supabaseAdmin.from('messages').delete().eq('recipient_id', userId);
    await supabaseAdmin.from('messages').delete().eq('sender_id', userId);
    await supabaseAdmin.from('artists').delete().eq('user_id', userId);

    const { data: deletedProfiles } = await supabaseAdmin
      .from('user_profiles')
      .delete()
      .eq('id', userId);

    if (supabaseAdmin.auth?.admin?.deleteUser) {
      const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
      const profileRemoved = Array.isArray(deletedProfiles) && deletedProfiles.length > 0;
      if (deleteError && !profileRemoved) {
        return res.status(400).json({
          success: false,
          message: deleteError.message || 'Failed to delete user account'
        });
      }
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
