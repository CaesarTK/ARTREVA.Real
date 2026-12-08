const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

// @desc    Register user
// @route   POST /api/auth/signup
// @access  Public
exports.signup = async (req, res) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const { password, confirmPassword } = req.body;

    // Validation
    if (!fullName || !email || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters'
      });
    }

    const rawServiceKey = (
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      ''
    ).trim();
    const hasDistinctServiceKey =
      isSupabaseConfigured &&
      Boolean(rawServiceKey) &&
      rawServiceKey !== (process.env.SUPABASE_ANON_KEY || '').trim();

    let createdUser = null;
    let accessToken = null;

    if (hasDistinctServiceKey && supabaseAdmin.auth?.admin?.createUser) {
      // Create already-confirmed user directly when service role key is configured
      const { data: adminData, error: adminErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName
        }
      });

      if (adminErr) {
        const errMsg = String(adminErr.message || '');
        if (errMsg.toLowerCase().includes('already') || errMsg.toLowerCase().includes('exists')) {
          return res.status(400).json({
            success: false,
            message: 'An account with this email already exists. Please sign in.'
          });
        }
        return res.status(400).json({
          success: false,
          message: errMsg || 'Unable to create account'
        });
      }

      createdUser = adminData?.user || null;

      if (createdUser?.id) {
        try {
          await supabaseAdmin.from('user_profiles').insert({
            id: createdUser.id,
            full_name: fullName,
            email: createdUser.email || email,
            role: 'client'
          });
        } catch (_e) {}

        const { data: signInData } = await supabase.auth.signInWithPassword({ email, password });
        accessToken = signInData?.session?.access_token || null;
      }
    } else {
      // Create user in local persistent store or Supabase Auth
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName
          }
        }
      });

      if (error) {
        return res.status(400).json({
          success: false,
          message: error.message
        });
      }

      // Supabase returns an empty identities array instead of an error when email confirmation is enabled and email already exists
      if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'An account with this email already exists. Please sign in.'
        });
      }

      createdUser = data?.user || null;
      accessToken = data?.session?.access_token || null;

      if (isSupabaseConfigured && createdUser?.id) {
        try {
          await supabaseAdmin.from('user_profiles').insert({
            id: createdUser.id,
            full_name: fullName,
            email: createdUser.email || email,
            role: 'client'
          });
        } catch (_e) {}
      }

      if (!accessToken && createdUser?.id && supabaseAdmin.auth?.admin?.updateUserById) {
        try {
          await supabaseAdmin.auth.admin.updateUserById(createdUser.id, { email_confirm: true });
          const { data: signInData } = await supabase.auth.signInWithPassword({ email, password });
          accessToken = signInData?.session?.access_token || null;
        } catch (_e) {}
      }
    }

    if (!createdUser) {
      return res.status(400).json({
        success: false,
        message: 'Unable to create account. Please try again.'
      });
    }

    const requiresEmailVerification = isSupabaseConfigured && !accessToken;

    // Return user data and session
    res.status(201).json({
      success: true,
      message: requiresEmailVerification
        ? 'Account created successfully! Please check your email to confirm your account, then continue to sign in.'
        : 'Account created successfully',
      requiresEmailVerification,
      token: accessToken,
      user: {
        id: createdUser.id,
        fullName: fullName,
        email: createdUser.email || email,
        role: 'client',
        isEmailVerified: createdUser.email_confirmed_at ? true : false
      }
    });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating account. Please try again.'
    });
  }
};

// @desc    Login user
// @route   POST /api/auth/signin
// @access  Public
exports.signin = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const { password } = req.body;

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
      const msg = String(error.message || '').toLowerCase();
      const errCode = String(error.code || '').toLowerCase();
      console.warn('Signin error:', error.code || error.status || '', error.message);

      if (errCode === 'email_not_confirmed' || msg.includes('confirm') || msg.includes('verif')) {
        return res.status(403).json({
          success: false,
          message: 'Please confirm your email address using the verification link sent to your inbox before signing in.'
        });
      }
      if (msg.includes('deactivated')) {
        return res.status(403).json({
          success: false,
          message: 'Your account has been deactivated. Please contact support.'
        });
      }
      if (msg.includes('banned') || msg.includes('suspended')) {
        return res.status(403).json({
          success: false,
          message: 'Your account has been suspended. Please contact support.'
        });
      }
      if (errCode === 'invalid_credentials' || msg.includes('invalid login credentials') || msg.includes('invalid email or password')) {
        return res.status(401).json({
          success: false,
          message: 'Invalid email or password'
        });
      }
      return res.status(error.status || 401).json({
        success: false,
        message: error.message || 'Unable to sign in. Please try again.'
      });
    }

    // Check auth metadata / ban status
    const metaStatus = data.user.user_metadata?.account_status;
    const isBanned = data.user.banned_until && new Date(data.user.banned_until) > new Date();
    if (metaStatus === 'suspended' || metaStatus === 'deactivated' || isBanned) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${metaStatus === 'deactivated' ? 'deactivated' : 'suspended'}. Please contact support.`
      });
    }

    // Fetch profile and any linked artist record with admin client (ensures existing/legacy accounts stay synced)
    const [{ data: profileData }, { data: artistRecord }] = await Promise.all([
      supabaseAdmin
        .from('user_profiles')
        .select('*')
        .eq('id', data.user.id)
        .single(),
      supabaseAdmin
        .from('artists')
        .select('*')
        .eq('user_id', data.user.id)
        .single()
    ]);

    const restrictedArtistStatus = artistRecord?.account_status;
    const effectiveRestriction = profileData?.status === 'suspended' || profileData?.status === 'deactivated'
      ? profileData.status
      : (restrictedArtistStatus === 'suspended' || restrictedArtistStatus === 'deactivated'
          ? restrictedArtistStatus
          : null);

    if (effectiveRestriction) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${effectiveRestriction === 'deactivated' ? 'deactivated' : 'suspended'}. Please contact support.`
      });
    }

    let resolvedRole = profileData?.role || 'client';
    const isArtistActivated = artistRecord?.artist_activated === true ||
      (artistRecord?.artist_activated === undefined && profileData?.role === 'artist');
    if (artistRecord?.application_status === 'approved' && isArtistActivated) {
      resolvedRole = 'artist';
    } else if (resolvedRole === 'artist' && artistRecord?.artist_activated === false) {
      resolvedRole = 'client';
    }

    const resolvedFullName =
      profileData?.full_name ||
      data.user.user_metadata?.full_name ||
      artistRecord?.artist_name ||
      artistRecord?.account_name ||
      (data.user.email ? data.user.email.split('@')[0] : 'User');

    // Backfill missing profile or stale role for existing accounts
    if (!profileData) {
      try {
        await supabaseAdmin.from('user_profiles').insert({
          id: data.user.id,
          full_name: resolvedFullName,
          email: data.user.email,
          role: resolvedRole
        });
      } catch (_e) {}
    } else if (profileData.role !== resolvedRole) {
      try {
        await supabaseAdmin.from('user_profiles').update({ role: resolvedRole }).eq('id', data.user.id);
      } catch (_e) {}
    }

    res.status(200).json({
      success: true,
      token: data.session.access_token,
      user: {
        id: data.user.id,
        fullName: resolvedFullName,
        email: data.user.email,
        role: resolvedRole,
        isEmailVerified: data.user.email_confirmed_at ? true : false
      }
    });
  } catch (error) {
    console.error('Signin error:', error);
    res.status(500).json({
      success: false,
      message: 'Error signing in. Please try again.'
    });
  }
};

// @desc    Verify email
// @route   POST /api/auth/verify-email
// @access  Public
exports.verifyEmail = async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Please provide verification token'
      });
    }

    // Verify email with Supabase
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: token,
      type: 'email'
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification token'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Email verified successfully'
    });
  } catch (error) {
    console.error('Email verification error:', error);
    res.status(500).json({
      success: false,
      message: 'Error verifying email. Please try again.'
    });
  }
};

// @desc    Resend verification email
// @route   POST /api/auth/resend-verification
// @access  Private
exports.resendVerification = async (req, res) => {
  try {
    const user = req.user;

    if (user.email_confirmed_at) {
      return res.status(400).json({
        success: false,
        message: 'Email already verified'
      });
    }

    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: user.email
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Verification email sent'
    });
  } catch (error) {
    console.error('Resend verification error:', error);
    res.status(500).json({
      success: false,
      message: 'Error sending verification email. Please try again.'
    });
  }
};

// @desc    Get current user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    const user = req.user;

    const [{ data: profile }, { data: artistRecord }] = await Promise.all([
      supabaseAdmin
        .from('user_profiles')
        .select('*')
        .eq('id', user.id)
        .single(),
      supabaseAdmin
        .from('artists')
        .select('*')
        .eq('user_id', user.id)
        .single()
    ]);

    let resolvedRole = profile?.role || 'client';
    const isArtistActivated = artistRecord?.artist_activated === true ||
      (artistRecord?.artist_activated === undefined && profile?.role === 'artist');
    if (artistRecord?.application_status === 'approved' && isArtistActivated) {
      resolvedRole = 'artist';
    } else if (resolvedRole === 'artist' && artistRecord?.artist_activated === false) {
      resolvedRole = 'client';
    }

    const resolvedFullName =
      profile?.full_name ||
      user.user_metadata?.full_name ||
      artistRecord?.artist_name ||
      artistRecord?.account_name ||
      (user.email ? user.email.split('@')[0] : 'User');

    if (!profile) {
      try {
        await supabaseAdmin.from('user_profiles').insert({
          id: user.id,
          full_name: resolvedFullName,
          email: user.email,
          role: resolvedRole
        });
      } catch (_e) {}
    } else if (profile.role !== resolvedRole) {
      try {
        await supabaseAdmin.from('user_profiles').update({ role: resolvedRole }).eq('id', user.id);
      } catch (_e) {}
    }

    res.status(200).json({
      success: true,
      user: {
        id: user.id,
        fullName: resolvedFullName,
        email: user.email,
        role: resolvedRole,
        isEmailVerified: user.email_confirmed_at ? true : false,
        createdAt: user.created_at
      }
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching user data'
    });
  }
};

// @desc    Forgot password
// @route   POST /api/auth/forgot-password
// @access  Public
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email address'
      });
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${process.env.FRONTEND_URL}/reset-password`
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Password reset email sent'
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      success: false,
      message: 'Error sending password reset email'
    });
  }
};

// @desc    Reset password
// @route   POST /api/auth/reset-password
// @access  Public
exports.resetPassword = async (req, res) => {
  try {
    const { password, confirmPassword } = req.body;

    if (!password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters'
      });
    }

    // Update password (user must be authenticated with reset token)
    const { data, error } = await supabase.auth.updateUser({
      password: password
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Password reset successfully',
      token: data.session?.access_token
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({
      success: false,
      message: 'Error resetting password'
    });
  }
};

// @desc    Sign out
// @route   POST /api/auth/signout
// @access  Private
exports.signout = async (req, res) => {
  try {
    const { error } = await supabase.auth.signOut();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Signed out successfully'
    });
  } catch (error) {
    console.error('Signout error:', error);
    res.status(500).json({
      success: false,
      message: 'Error signing out'
    });
  }
};
