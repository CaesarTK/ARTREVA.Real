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
    const [{ data: prof }, { data: artRows }] = await Promise.all([
      supabaseAdmin.from('user_profiles').select('*').eq('id', user.id).single(),
      supabaseAdmin.from('artists').select('*').eq('user_id', user.id).limit(10)
    ]);
    const suspendedArtist = (artRows || []).find(
      a => a.account_status === 'suspended' || a.account_status === 'deactivated'
    );
    const secondaryStatus = prof?.status === 'suspended' || prof?.status === 'deactivated'
      ? prof.status
      : (suspendedArtist ? suspendedArtist.account_status : null);

    if (secondaryStatus) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${secondaryStatus === 'deactivated' ? 'deactivated' : 'suspended'}.`
      });
    }

    // Attach user, profile & artist rows to request so downstream middleware/handlers avoid duplicate queries
    req.user = user;
    req.userProfile = prof || null;
    req.userArtists = Array.isArray(artRows) ? artRows : [];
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
      // Reuse profile resolved during protect() when available
      let profile = req.userProfile;
      if (!profile) {
        const { data: fetchedProfile } = await supabaseAdmin
          .from('user_profiles')
          .select('role, full_name')
          .eq('id', req.user.id)
          .single();
        profile = fetchedProfile || null;
      }

      if (profile && roles.includes(profile.role)) {
        return next();
      }

      // Recover seamlessly if user is an activated or approved artist whose user_profiles row was out of sync
      if (roles.includes('artist')) {
        const meta = req.user.user_metadata || {};
        if (meta.artist_approval_status !== 'declined') {
          let rows = Array.isArray(req.userArtists) ? req.userArtists : null;
          if (!rows) {
            const { data: artistRows } = await supabaseAdmin
              .from('artists')
              .select('id, application_status, is_available, account_name, created_at')
              .eq('user_id', req.user.id)
              .order('created_at', { ascending: false });
            rows = Array.isArray(artistRows) ? artistRows : [];
          } else {
            rows = rows.slice().sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
          }
          const approvedArtist = rows.find(a => a.application_status === 'approved');
          const hasApprovedAccess =
            meta.artist_activated === true ||
            (approvedArtist && approvedArtist.is_available !== false && meta.artist_approval_status !== 'pending');

          if (hasApprovedAccess) {
            const fullName = profile?.full_name || meta.full_name || approvedArtist?.account_name || 'Artist';
            await supabaseAdmin
              .from('user_profiles')
              .upsert({ id: req.user.id, full_name: fullName, role: 'artist' }, { onConflict: 'id' })
              .catch(() => {});
            return next();
          }
        }
      }

      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action.'
      });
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
