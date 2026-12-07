const { supabase, supabaseAdmin } = require('../config/supabase');

async function attachProfiles(artists) {
  if (!Array.isArray(artists) || artists.length === 0) return artists || [];

  const userIds = [...new Set(artists.map(a => a.user_id).filter(Boolean))];
  const profileMap = new Map();
  const emailMap = new Map();

  if (userIds.length > 0) {
    const { data: profiles } = await supabaseAdmin
      .from('user_profiles')
      .select('id, full_name')
      .in('id', userIds);

    (profiles || []).forEach(p => profileMap.set(p.id, p));

    if (supabaseAdmin.auth?.admin?.listUsers) {
      try {
        const { data: usersData } = await supabaseAdmin.auth.admin.listUsers();
        (usersData?.users || []).forEach(u => {
          emailMap.set(u.id, u.email || '');
        });
      } catch (_e) {}
    }
  }

  return artists.map(artist => {
    const prof = profileMap.get(artist.user_id);
    const existing = artist.user_profiles;
    const fullName = existing?.full_name || prof?.full_name || artist.account_name || 'Artist Applicant';
    const email = existing?.email || prof?.email || emailMap.get(artist.user_id) || '';
    return {
      ...artist,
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

    // Update user role to artist
    await supabaseAdmin
      .from('user_profiles')
      .update({ role: 'artist' })
      .eq('id', artist.user_id);

    res.status(200).json({
      success: true,
      message: 'Artist application approved successfully',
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

// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private (Admin)
exports.getAllUsers = async (req, res) => {
  try {
    const { page = 1, limit = 20, role } = req.query;
    const offset = (page - 1) * limit;

    let query = supabaseAdmin
      .from('user_profiles')
      .select('*', { count: 'exact' });

    if (role) {
      query = query.eq('role', role);
    }

    const { data: users, error, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const emailMap = new Map();
    if (supabaseAdmin.auth?.admin?.listUsers) {
      const { data: usersData } = await supabaseAdmin.auth.admin.listUsers().catch(() => ({ data: null }));
      (usersData?.users || []).forEach(u => emailMap.set(u.id, u.email || ''));
    }

    const enrichedUsers = (users || []).map(u => ({
      ...u,
      email: u.email || emailMap.get(u.id) || ''
    }));

    res.status(200).json({
      success: true,
      users: enrichedUsers,
      totalPages: Math.ceil((count || 0) / limit),
      currentPage: parseInt(page),
      totalUsers: count || 0
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching users'
    });
  }
};

// @desc    Deactivate/Activate user
// @route   PUT /api/admin/users/:id/toggle-status
// @access  Private (Admin)
exports.toggleUserStatus = async (req, res) => {
  try {
    // Note: Supabase Auth doesn't have a built-in "active" field
    // We would need to implement this with custom logic or use RLS policies
    
    res.status(200).json({
      success: true,
      message: 'User status feature coming soon'
    });
  } catch (error) {
    console.error('Toggle user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating user status'
    });
  }
};
