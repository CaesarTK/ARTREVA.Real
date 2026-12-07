const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

// @desc    Admin login
// @route   POST /api/admin/auth/signin
// @access  Public
exports.signin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    if (!isSupabaseConfigured) {
      return res.status(503).json({
        success: false,
        message: 'Supabase is not connected in this environment. Add SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_KEY to your environment variables / Secrets to use your Supabase admin account.'
      });
    }

    const normalizedEmail = (email || '').trim().toLowerCase();

    // Sign in with Supabase
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password
    });

    if (error) {
      const msg = error.message && error.message.toLowerCase().includes('confirm')
        ? 'Admin email is not confirmed in Supabase. Confirm the user in Authentication → Users.'
        : 'Invalid email or password';
      return res.status(401).json({
        success: false,
        message: msg
      });
    }

    // Check if user is admin
    const { data: admin, error: adminError } = await supabaseAdmin
      .from('admins')
      .select('*')
      .eq('id', data.user.id)
      .single();

    if (adminError || !admin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Admin privileges required.'
      });
    }

    if (!admin.is_active) {
      return res.status(401).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    // Update last login
    await supabaseAdmin
      .from('admins')
      .update({ last_login: new Date().toISOString() })
      .eq('id', admin.id);

    res.status(200).json({
      success: true,
      token: data.session.access_token,
      admin: {
        id: admin.id,
        fullName: admin.full_name,
        email: data.user.email,
        role: admin.role,
        permissions: admin.permissions
      }
    });
  } catch (error) {
    console.error('Admin signin error:', error);
    res.status(500).json({
      success: false,
      message: 'Error signing in. Please try again.'
    });
  }
};

// @desc    Get current admin
// @route   GET /api/admin/auth/me
// @access  Private (Admin)
exports.getMe = async (req, res) => {
  try {
    const admin = req.admin;

    res.status(200).json({
      success: true,
      admin: {
        id: admin.id,
        fullName: admin.full_name,
        email: req.user.email,
        role: admin.role,
        permissions: admin.permissions,
        lastLogin: admin.last_login,
        createdAt: admin.created_at
      }
    });
  } catch (error) {
    console.error('Get admin error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching admin data'
    });
  }
};

const ALL_ADMIN_PERMISSIONS = [
  'manage-artists',
  'manage-commissions',
  'manage-users',
  'send-announcements',
  'send-notifications',
  'view-analytics',
  'manage-admins'
];

// @desc    List all admins
// @route   GET /api/admin/admins
// @access  Private (Admin)
exports.listAdmins = async (req, res) => {
  try {
    const { data: admins, error } = await supabaseAdmin
      .from('admins')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    let emailMap = new Map();
    if (supabaseAdmin.auth?.admin?.listUsers) {
      const { data: usersData } = await supabaseAdmin.auth.admin.listUsers();
      (usersData?.users || []).forEach(u => emailMap.set(u.id, u.email));
    }

    const enriched = (admins || []).map(a => ({
      id: a.id,
      fullName: a.full_name,
      email: a.email || emailMap.get(a.id) || '',
      role: a.role,
      isActive: a.is_active,
      createdAt: a.created_at
    }));

    res.status(200).json({ success: true, admins: enriched });
  } catch (error) {
    console.error('List admins error:', error);
    res.status(500).json({ success: false, message: 'Error fetching admins' });
  }
};

// @desc    Create a new admin
// @route   POST /api/admin/admins
// @access  Private (Admin)
exports.createAdmin = async (req, res) => {
  try {
    const { fullName, email, password, role = 'super-admin' } = req.body;
    const normalizedEmail = (email || '').trim().toLowerCase();

    if (!fullName || !normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide full name, email, and password'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters'
      });
    }

    const { data: createdAuth, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName }
    });

    if (authError || !createdAuth?.user) {
      return res.status(400).json({
        success: false,
        message: authError?.message || 'Unable to create admin auth user'
      });
    }

    const adminRow = {
      id: createdAuth.user.id,
      full_name: fullName.trim(),
      role: role === 'moderator' ? 'moderator' : 'super-admin',
      permissions: ALL_ADMIN_PERMISSIONS,
      is_active: true
    };
    if (!require('../config/supabase').isSupabaseConfigured) {
      adminRow.email = normalizedEmail;
    }

    const { data: newAdmin, error: insertError } = await supabaseAdmin
      .from('admins')
      .insert(adminRow)
      .select()
      .single();

    if (insertError) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
      return res.status(400).json({ success: false, message: insertError.message });
    }

    res.status(201).json({
      success: true,
      message: 'New admin created successfully',
      admin: {
        id: newAdmin.id,
        fullName: newAdmin.full_name,
        email: normalizedEmail,
        role: newAdmin.role
      }
    });
  } catch (error) {
    console.error('Create admin error:', error);
    res.status(500).json({ success: false, message: 'Error creating admin' });
  }
};

// @desc    Delete current admin and create a new one atomically
// @route   POST /api/admin/admins/replace
// @access  Private (Admin)
exports.replaceCurrentAdmin = async (req, res) => {
  try {
    const { fullName, email, password } = req.body;
    const normalizedEmail = (email || '').trim().toLowerCase();

    if (!fullName || !normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide full name, email, and password for the new admin'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters'
      });
    }

    const oldAdminId = req.admin.id;

    // 1. Create the new auth user
    const { data: createdAuth, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName.trim() }
    });

    if (authError || !createdAuth?.user) {
      return res.status(400).json({
        success: false,
        message: authError?.message || 'Unable to create new admin user'
      });
    }

    // 2. Insert new admin record
    const adminRow = {
      id: createdAuth.user.id,
      full_name: fullName.trim(),
      role: 'super-admin',
      permissions: ALL_ADMIN_PERMISSIONS,
      is_active: true
    };
    if (!require('../config/supabase').isSupabaseConfigured) {
      adminRow.email = normalizedEmail;
    }

    const { data: newAdmin, error: insertError } = await supabaseAdmin
      .from('admins')
      .insert(adminRow)
      .select()
      .single();

    if (insertError) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
      return res.status(400).json({ success: false, message: insertError.message });
    }

    // 3. Delete previous admin record & auth user
    await supabaseAdmin.from('admins').delete().eq('id', oldAdminId);
    await supabaseAdmin.auth.admin.deleteUser(oldAdminId).catch(() => {});

    // 4. Sign in as the new admin so the session seamlessly continues
    const { data: signInData } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password
    });

    res.status(201).json({
      success: true,
      message: 'Previous admin deleted and new admin created successfully',
      token: signInData?.session?.access_token || null,
      admin: {
        id: newAdmin.id,
        fullName: newAdmin.full_name,
        email: normalizedEmail,
        role: newAdmin.role,
        permissions: newAdmin.permissions
      }
    });
  } catch (error) {
    console.error('Replace admin error:', error);
    res.status(500).json({ success: false, message: 'Error replacing admin' });
  }
};

// @desc    Delete an admin by ID
// @route   DELETE /api/admin/admins/:id
// @access  Private (Admin)
exports.deleteAdmin = async (req, res) => {
  try {
    const targetId = req.params.id;
    const { data: allAdmins } = await supabaseAdmin.from('admins').select('id');

    if (!allAdmins || allAdmins.length <= 1) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete the only remaining admin. Use Replace Current Admin instead.'
      });
    }

    await supabaseAdmin.from('admins').delete().eq('id', targetId);
    await supabaseAdmin.auth.admin.deleteUser(targetId).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Admin deleted successfully',
      deletedSelf: targetId === req.admin.id
    });
  } catch (error) {
    console.error('Delete admin error:', error);
    res.status(500).json({ success: false, message: 'Error deleting admin' });
  }
};
