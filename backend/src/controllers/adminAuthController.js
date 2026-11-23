const { supabase, supabaseAdmin } = require('../config/supabase');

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

    // Sign in with Supabase
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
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
