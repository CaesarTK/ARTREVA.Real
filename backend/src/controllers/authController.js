const path = require('path');
const crypto = require('crypto');
const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const {
  POLICY_VERSION,
  hasUserAcknowledgedSafety,
  saveUserSafetyAcknowledgement
} = require('./safetyController');

const SUGGESTED_AVATARS = new Set([
  '/assets/avatars/avatar-1.jpg',
  '/assets/avatars/avatar-2.jpg',
  '/assets/avatars/avatar-3.jpg',
  '/assets/avatars/avatar-4.jpg'
]);

async function findBestArtistForUser(userId) {
  if (!userId) return null;
  const { data: rows } = await supabaseAdmin
    .from('artists')
    .select('id, application_status, is_available, account_name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return null;
  return (
    list.find(r => r.application_status === 'approved') ||
    list.find(r => r.application_status === 'pending') ||
    list[0]
  );
}

function resolveUserArtistFlags(user, profile, artistRec) {
  const meta = user?.user_metadata || {};
  const isDeclined = meta.artist_approval_status === 'declined';
  const isPendingPrompt = meta.artist_approval_status === 'pending';
  const hasApprovedArtist = Boolean(artistRec && artistRec.application_status === 'approved');
  const artistActivated = !isDeclined && (
    profile?.role === 'artist' ||
    Boolean(meta.artist_activated) ||
    (hasApprovedArtist && artistRec.is_available !== false && !isPendingPrompt)
  );
  const role = artistActivated ? 'artist' : (profile?.role || 'client');
  const approvalStatus = artistActivated
    ? 'accepted'
    : (meta.artist_approval_status || (hasApprovedArtist ? 'pending' : ''));
  return { artistActivated, role, approvalStatus };
}

// @desc    Register user
// @route   POST /api/auth/signup
// @access  Public
exports.signup = async (req, res) => {
  try {
    const { fullName, email, password, confirmPassword, safetyPolicyAccepted } = req.body || {};
    const cleanName = String(fullName || '').trim();
    const normalizedEmail = String(email || '').trim().toLowerCase();

    // Validation
    if (!cleanName || !normalizedEmail || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    if (safetyPolicyAccepted === false) {
      return res.status(400).json({
        success: false,
        message: 'You must acknowledge the Artreva Off-Platform Communication & Transaction Policy to create an account'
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

    // Create confirmed user so users can sign in immediately without getting blocked by unconfirmed email
    const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: cleanName
      }
    });

    if (createError || !createdData?.user) {
      const msg = createError?.message || 'Unable to create account';
      const friendly = /already.*(registered|exists)/i.test(msg)
        ? 'An account with this email already exists'
        : msg;
      return res.status(400).json({
        success: false,
        message: friendly
      });
    }

    const userId = createdData.user.id;

    // Ensure user_profiles record exists
    await supabaseAdmin
      .from('user_profiles')
      .upsert({
        id: userId,
        full_name: cleanName,
        role: 'client'
      }, { onConflict: 'id' });

    let safetyAcknowledged = false;
    if (safetyPolicyAccepted === true) {
      await saveUserSafetyAcknowledgement(userId, 'signup', { full_name: cleanName });
      safetyAcknowledged = true;
    }

    // Sign in immediately to return a valid session token
    const { data: signInData } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password
    });

    res.status(201).json({
      success: true,
      message: 'Account created successfully',
      token: signInData?.session?.access_token || null,
      user: {
        id: userId,
        fullName: cleanName,
        email: createdData.user.email || normalizedEmail,
        role: 'client',
        avatarUrl: '',
        safetyAcknowledged,
        safetyPolicyVersion: POLICY_VERSION,
        isEmailVerified: true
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
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();

    // Validation
    if (!normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    // Sign in with Supabase
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password
    });

    if (error || !data?.user || !data?.session) {
      const needsConfirm = error?.message && error.message.toLowerCase().includes('confirm');
      return res.status(401).json({
        success: false,
        message: needsConfirm
          ? 'Please verify your email address before signing in.'
          : 'Invalid email or password'
      });
    }

    const accountStatus = data.user.user_metadata?.account_status;
    const isBanned = data.user.banned_until && new Date(data.user.banned_until) > new Date();
    if (accountStatus === 'suspended' || accountStatus === 'deactivated' || isBanned) {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${accountStatus === 'deactivated' ? 'deactivated' : 'suspended'}. Please contact support.`
      });
    }

    // Get user profile, artist record existence, & safety acknowledgement status
    const [{ data: profile }, artistRec, safetyStatus] = await Promise.all([
      supabaseAdmin
        .from('user_profiles')
        .select('role, full_name')
        .eq('id', data.user.id)
        .single(),
      findBestArtistForUser(data.user.id),
      hasUserAcknowledgedSafety(data.user)
    ]);

    const resolvedFlags = resolveUserArtistFlags(data.user, profile, artistRec);
    const fullName = profile?.full_name || data.user.user_metadata?.full_name || artistRec?.account_name || 'User';

    if (resolvedFlags.artistActivated && profile?.role !== 'artist') {
      await supabaseAdmin
        .from('user_profiles')
        .upsert({ id: data.user.id, full_name: fullName, role: 'artist' }, { onConflict: 'id' })
        .catch(() => {});
    }

    res.status(200).json({
      success: true,
      token: data.session.access_token,
      user: {
        id: data.user.id,
        fullName,
        email: data.user.email,
        role: resolvedFlags.role,
        avatarUrl: data.user.user_metadata?.avatar_url || '',
        hasArtistProfile: Boolean(artistRec?.id),
        artistActivated: resolvedFlags.artistActivated,
        artistApprovalStatus: resolvedFlags.approvalStatus,
        safetyAcknowledged: safetyStatus.acknowledged,
        safetyPolicyVersion: safetyStatus.policyVersion,
        isEmailVerified: Boolean(data.user.email_confirmed_at)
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
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!rawToken) {
      return res.status(400).json({
        success: false,
        message: 'Please provide verification token'
      });
    }

    let verifyRes;
    if (/^\d{6}$/.test(rawToken)) {
      if (!rawEmail) {
        return res.status(400).json({
          success: false,
          message: 'Please provide the email address associated with this verification code'
        });
      }
      verifyRes = await supabase.auth.verifyOtp({
        email: rawEmail,
        token: rawToken,
        type: 'email'
      });
      if (verifyRes.error) {
        verifyRes = await supabase.auth.verifyOtp({
          email: rawEmail,
          token: rawToken,
          type: 'signup'
        });
      }
    } else {
      verifyRes = await supabase.auth.verifyOtp({
        token_hash: rawToken,
        type: 'email'
      });
    }

    if (verifyRes.error) {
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
    const user = req.user;

    // Get user profile, artist record existence, & safety status
    const [{ data: profile }, artistRec, safetyStatus] = await Promise.all([
      supabaseAdmin
        .from('user_profiles')
        .select('role, full_name')
        .eq('id', user.id)
        .single(),
      findBestArtistForUser(user.id),
      hasUserAcknowledgedSafety(user)
    ]);

    const resolvedFlags = resolveUserArtistFlags(user, profile, artistRec);
    const fullName = profile?.full_name || user.user_metadata?.full_name || artistRec?.account_name || 'User';

    if (resolvedFlags.artistActivated && profile?.role !== 'artist') {
      await supabaseAdmin
        .from('user_profiles')
        .upsert({ id: user.id, full_name: fullName, role: 'artist' }, { onConflict: 'id' })
        .catch(() => {});
    }

    res.status(200).json({
      success: true,
      user: {
        id: user.id,
        fullName,
        email: user.email,
        role: resolvedFlags.role,
        avatarUrl: user.user_metadata?.avatar_url || '',
        hasArtistProfile: Boolean(artistRec?.id),
        artistActivated: resolvedFlags.artistActivated,
        artistApprovalStatus: resolvedFlags.approvalStatus,
        safetyAcknowledged: safetyStatus.acknowledged,
        safetyPolicyVersion: safetyStatus.policyVersion,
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

    const configuredFrontendUrl = String(process.env.FRONTEND_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const requestOrigin = configuredFrontendUrl ||
      (String(req.headers.origin || '').trim().replace(/\/+$/, '')) ||
      (req.get('host') ? `${req.protocol || 'http'}://${req.get('host')}` : '');

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: requestOrigin ? `${requestOrigin}/reset-password` : undefined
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
// @access  Private (authenticated recovery/session token)
exports.resetPassword = async (req, res) => {
  try {
    const userId = req.user?.id;
    const { password, confirmPassword } = req.body || {};

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required to reset password'
      });
    }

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

    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message || 'Unable to reset password'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Password reset successfully'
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

// @desc    Update current user profile (name and/or suggested avatar)
// @route   PUT /api/auth/profile
// @access  Private
exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { fullName, avatarUrl } = req.body || {};
    const updatesMeta = { ...(req.user.user_metadata || {}) };

    if (typeof fullName === 'string' && fullName.trim()) {
      const trimmedName = fullName.trim().slice(0, 100);
      updatesMeta.full_name = trimmedName;
      await supabaseAdmin
        .from('user_profiles')
        .upsert({ id: userId, full_name: trimmedName }, { onConflict: 'id' });
    }

    if (typeof avatarUrl === 'string') {
      const trimmedAvatar = avatarUrl.trim();
      let isSafeAvatar = trimmedAvatar === '' || SUGGESTED_AVATARS.has(trimmedAvatar);
      if (!isSafeAvatar) {
        try {
          const parsed = new URL(trimmedAvatar);
          isSafeAvatar = (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password;
        } catch (_err) {
          isSafeAvatar = false;
        }
      }
      if (isSafeAvatar) {
        updatesMeta.avatar_url = trimmedAvatar;
      } else {
        return res.status(400).json({
          success: false,
          message: 'Invalid avatar selection'
        });
      }
    }

    const { data: updatedAuth, error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: updatesMeta
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message || 'Unable to update profile'
      });
    }

    const { data: profile } = await supabaseAdmin
      .from('user_profiles')
      .select('role, full_name')
      .eq('id', userId)
      .single();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: userId,
        fullName: profile?.full_name || updatedAuth?.user?.user_metadata?.full_name || 'User',
        email: req.user.email,
        role: profile?.role || 'client',
        avatarUrl: updatedAuth?.user?.user_metadata?.avatar_url || updatesMeta.avatar_url || '',
        isEmailVerified: Boolean(req.user.email_confirmed_at)
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating profile'
    });
  }
};

// @desc    Upload custom profile avatar image
// @route   POST /api/auth/avatar
// @access  Private
exports.uploadAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file'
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
    const fileName = `avatar_${userId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    let avatarUrl = '';

    if (isSupabaseConfigured) {
      const { data: buckets } = await supabaseAdmin.storage.listBuckets();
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
          message: uploadError.message || 'Failed to upload profile image'
        });
      }

      const { data: urlData } = supabaseAdmin.storage.from('profiles').getPublicUrl(fileName);
      avatarUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    } else {
      avatarUrl = `data:${req.file.mimetype || 'image/jpeg'};base64,${req.file.buffer.toString('base64')}`;
    }

    const updatesMeta = {
      ...(req.user.user_metadata || {}),
      avatar_url: avatarUrl
    };

    const { error: metaErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: updatesMeta
    });

    if (metaErr) {
      return res.status(400).json({
        success: false,
        message: metaErr.message || 'Unable to save avatar'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Profile image updated successfully',
      avatarUrl
    });
  } catch (error) {
    console.error('Upload avatar error:', error);
    res.status(500).json({
      success: false,
      message: 'Error uploading profile image'
    });
  }
};
