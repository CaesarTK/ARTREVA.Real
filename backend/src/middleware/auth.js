const { supabase, supabaseAdmin } = require('../config/supabase');

// Protect routes - verify JWT token from Supabase
exports.protect = async (req, res, next) => {
  try {
    let token;

    // Check for token in headers
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1]?.trim();
    }

    if (!token || token === 'undefined' || token === 'null') {
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({
        success: false,
        message: 'You are not logged in. Please log in to access this resource.'
      });
    }

    // Verify token with Supabase
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({
        success: false,
        message: 'Invalid token. Please log in again.'
      });
    }

    const accountStatus = user.user_metadata?.account_status;
    const isBanned = user.banned_until && new Date(user.banned_until) > new Date();
    if (accountStatus === 'suspended' || accountStatus === 'deactivated' || isBanned) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${accountStatus === 'deactivated' ? 'deactivated' : 'suspended'}.`
      });
    }

    // Also enforce status from user_profiles / artists for existing sessions
    const [{ data: prof }, { data: art }] = await Promise.all([
      supabaseAdmin.from('user_profiles').select('*').eq('id', user.id).single(),
      supabaseAdmin.from('artists').select('*').eq('user_id', user.id).single()
    ]);
    const secondaryStatus = prof?.status === 'suspended' || prof?.status === 'deactivated'
      ? prof.status
      : (art?.account_status === 'suspended' || art?.account_status === 'deactivated' ? art.account_status : null);

    if (secondaryStatus) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${secondaryStatus === 'deactivated' ? 'deactivated' : 'suspended'}.`
      });
    }

    // Attach user to request
    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(401).json({
      success: false,
      message: 'Authentication failed.'
    });
  }
};

// Admin authentication
exports.protectAdmin = async (req, res, next) => {
  try {
    let token;

    // Check for token in headers
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1]?.trim();
    }

    if (!token || token === 'undefined' || token === 'null') {
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({
        success: false,
        message: 'You are not logged in. Please log in to access this resource.'
      });
    }

    // Verify token with Supabase
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({
        success: false,
        message: 'Invalid token. Please log in again.'
      });
    }

    // Check if user is admin
    const { data: admin, error: adminError } = await supabaseAdmin
      .from('admins')
      .select('*')
      .eq('id', user.id)
      .eq('is_active', true)
      .single();

    if (adminError || !admin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Admin privileges required.'
      });
    }

    // Attach user and admin to request
    req.user = user;
    req.admin = admin;
    req.token = token;
    next();
  } catch (error) {
    console.error('Admin auth middleware error:', error);
    return res.status(401).json({
      success: false,
      message: 'Authentication failed.'
    });
  }
};

// Restrict to specific roles
exports.restrictTo = (...roles) => {
  return async (req, res, next) => {
    try {
      // Get user profile to check role
      const { data: profile } = await supabaseAdmin
        .from('user_profiles')
        .select('role')
        .eq('id', req.user.id)
        .single();

      if (!profile || !roles.includes(profile.role)) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to perform this action.'
        });
      }

      next();
    } catch (error) {
      console.error('Role restriction error:', error);
      return res.status(403).json({
        success: false,
        message: 'Permission check failed.'
      });
    }
  };
};

// Check if email is verified
exports.requireEmailVerification = (req, res, next) => {
  if (!req.user.email_confirmed_at) {
    return res.status(403).json({
      success: false,
      message: 'Please verify your email address to access this resource.'
    });
  }
  next();
};
