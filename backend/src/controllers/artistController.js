const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

// @desc    Submit artist application
// @route   POST /api/artists/apply
// @access  Public / Private
exports.applyAsArtist = async (req, res) => {
  try {
    const crypto = require('crypto');
    let userId = req.user?.id || null;

    // Check if authenticated user already has an application
    if (userId) {
      const { data: existingApplication } = await supabaseAdmin
        .from('artists')
        .select('id')
        .eq('user_id', userId)
        .single();

      if (existingApplication) {
        return res.status(400).json({
          success: false,
          message: 'You have already submitted an artist application'
        });
      }
    }

    // Normalize fields from both API payloads and artist-application.html form
    const phoneNumber = req.body.phoneNumber;
    const state = req.body.state || req.body.cityState;
    const address = req.body.address || req.body.fullAddress;
    const yearsOfExperience = req.body.yearsOfExperience ?? req.body.yearsExperience;
    const completedOrders = req.body.completedOrders ?? req.body.orderCapacity ?? '0';
    const bankName = req.body.bankName;
    const accountNumber = (req.body.accountNumber || '').trim();
    const accountName = req.body.accountName;
    const signature = req.body.signature;

    if (!phoneNumber || !state || !address || yearsOfExperience === undefined || yearsOfExperience === '' ||
        !bankName || !accountNumber || !accountName || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    // Validate account number
    if (!/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Account number must be 10 digits'
      });
    }

    // Ensure a valid auth user & user_profiles record exists for unauthenticated applications
    if (!userId) {
      const applicantName = (req.body.fullLegalName || req.body.artistName || accountName || 'Artist Applicant').trim();
      const rawEmail = (req.body.emailAddress || '').trim().toLowerCase();

      if (isSupabaseConfigured) {
        const applicantEmail = rawEmail || `applicant_${crypto.randomUUID().slice(0, 8)}@applicant.artreva.local`;
        const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
          email: applicantEmail,
          password: crypto.randomUUID(),
          email_confirm: true,
          user_metadata: { full_name: applicantName }
        });

        if (!authErr && createdAuth?.user) {
          userId = createdAuth.user.id;
          await supabaseAdmin
            .from('user_profiles')
            .upsert({ id: userId, full_name: applicantName, role: 'client' }, { onConflict: 'id' });
        } else if (rawEmail) {
          const { data: usersList } = await supabaseAdmin.auth.admin.listUsers();
          const existingUser = (usersList?.users || []).find(u => (u.email || '').toLowerCase() === rawEmail);
          if (!existingUser) {
            return res.status(400).json({
              success: false,
              message: authErr?.message || 'Unable to register applicant account'
            });
          }
          userId = existingUser.id;
          const { data: existingApplication } = await supabaseAdmin
            .from('artists')
            .select('id')
            .eq('user_id', userId)
            .single();
          if (existingApplication) {
            return res.status(400).json({
              success: false,
              message: 'An artist application with this email has already been submitted'
            });
          }
          await supabaseAdmin
            .from('user_profiles')
            .upsert({ id: userId, full_name: applicantName, role: 'client' }, { onConflict: 'id' });
        } else {
          return res.status(400).json({
            success: false,
            message: authErr?.message || 'Unable to create applicant user'
          });
        }
      } else {
        userId = crypto.randomUUID();
        await supabaseAdmin.from('user_profiles').insert({
          id: userId,
          full_name: applicantName,
          email: rawEmail,
          role: 'client'
        });
      }
    }

    // Portfolio images, videos, and profile links are optional for testing
    const portfolioImages = [];
    const portfolioVideos = [];

    const uploadedImages = [
      ...(req.files?.portfolioImages || []),
      ...((req.files?.portfolioFiles || []).filter(f => f.mimetype?.startsWith('image/')))
    ];
    const uploadedVideos = [
      ...(req.files?.portfolioVideos || []),
      ...((req.files?.portfolioFiles || []).filter(f => f.mimetype?.startsWith('video/')))
    ];

    for (const file of uploadedImages) {
      const fileName = `${userId}_${Date.now()}_${file.originalname}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: false
        });

      if (uploadError) {
        console.error('Image upload error:', uploadError);
        continue;
      }

      const { data: urlData } = supabaseAdmin.storage
        .from('portfolios')
        .getPublicUrl(fileName);

      portfolioImages.push(urlData.publicUrl);
    }

    for (const file of uploadedVideos) {
      const fileName = `${userId}_${Date.now()}_${file.originalname}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from('portfolios')
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: false
        });

      if (uploadError) {
        console.error('Video upload error:', uploadError);
        continue;
      }

      const { data: urlData } = supabaseAdmin.storage
        .from('portfolios')
        .getPublicUrl(fileName);

      portfolioVideos.push(urlData.publicUrl);
    }

    // Create artist application
    const { data: artist, error } = await supabaseAdmin
      .from('artists')
      .insert({
        user_id: userId,
        phone_number: phoneNumber,
        state,
        address,
        years_of_experience: parseInt(yearsOfExperience, 10) || 0,
        completed_orders: parseInt(completedOrders, 10) || 0,
        bank_name: bankName,
        account_number: accountNumber,
        account_name: accountName,
        signature,
        bio: req.body.aboutWork || '',
        specialties: req.body.mainMedium ? [req.body.mainMedium.trim()] : [],
        application_status: 'pending'
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    // Insert portfolio files only if any were uploaded
    const portfolioEntries = [
      ...portfolioImages.map(url => ({
        artist_id: artist.id,
        file_path: url,
        file_type: 'image',
        file_size: 0
      })),
      ...portfolioVideos.map(url => ({
        artist_id: artist.id,
        file_path: url,
        file_type: 'video',
        file_size: 0
      }))
    ];

    if (portfolioEntries.length > 0) {
      await supabaseAdmin.from('portfolio_files').insert(portfolioEntries);
    }

    res.status(201).json({
      success: true,
      message: 'Application submitted successfully. We will review it and get back to you soon.',
      application: {
        id: artist.id,
        status: artist.application_status,
        submittedAt: artist.created_at
      }
    });
  } catch (error) {
    console.error('Apply as artist error:', error);
    res.status(500).json({
      success: false,
      message: 'Error submitting application. Please try again.'
    });
  }
};

// @desc    Get artist application status
// @route   GET /api/artists/application
// @access  Private
exports.getApplicationStatus = async (req, res) => {
  try {
    const { data: artist, error } = await supabase
      .from('artists')
      .select(`
        *,
        portfolio_files (*)
      `)
      .eq('user_id', req.user.id)
      .single();

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'No application found'
      });
    }

    res.status(200).json({
      success: true,
      application: artist
    });
  } catch (error) {
    console.error('Get application error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching application'
    });
  }
};

// @desc    Get all artists (approved)
// @route   GET /api/artists
// @access  Public
exports.getAllArtists = async (req, res) => {
  try {
    const { page = 1, limit = 12, sortBy = 'rating' } = req.query;
    const offset = (page - 1) * limit;

    const { data: artists, error, count } = await supabase
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `, { count: 'exact' })
      .eq('application_status', 'approved')
      .eq('is_available', true)
      .order(sortBy === 'rating' ? 'rating' : 'created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const userIds = [...new Set((artists || []).map(a => a.user_id).filter(Boolean))];
    const profileMap = new Map();
    if (userIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('id, full_name')
        .in('id', userIds);
      (profiles || []).forEach(p => profileMap.set(p.id, p));
    }

    const enrichedArtists = (artists || []).map(a => ({
      ...a,
      user_profiles: a.user_profiles || (profileMap.has(a.user_id) ? { full_name: profileMap.get(a.user_id).full_name } : { full_name: a.account_name || 'Artist' })
    }));

    res.status(200).json({
      success: true,
      artists: enrichedArtists,
      totalPages: Math.ceil((count || 0) / limit),
      currentPage: parseInt(page),
      totalArtists: count || 0
    });
  } catch (error) {
    console.error('Get artists error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artists'
    });
  }
};

// @desc    Get artist by ID
// @route   GET /api/artists/:id
// @access  Public
exports.getArtistById = async (req, res) => {
  try {
    const { data: artist, error } = await supabase
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `)
      .eq('id', req.params.id)
      .eq('application_status', 'approved')
      .single();

    if (error || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist not found'
      });
    }

    let profile = artist.user_profiles;
    if (!profile && artist.user_id) {
      const { data: prof } = await supabaseAdmin
        .from('user_profiles')
        .select('full_name')
        .eq('id', artist.user_id)
        .single();
      profile = prof ? { full_name: prof.full_name } : { full_name: artist.account_name || 'Artist' };
    }

    res.status(200).json({
      success: true,
      artist: {
        ...artist,
        user_profiles: profile
      }
    });
  } catch (error) {
    console.error('Get artist error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching artist'
    });
  }
};

// @desc    Update artist profile
// @route   PUT /api/artists/profile
// @access  Private (Artist only)
exports.updateProfile = async (req, res) => {
  try {
    const { data: artist } = await supabase
      .from('artists')
      .select('*')
      .eq('user_id', req.user.id)
      .single();

    if (!artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist profile not found'
      });
    }

    if (artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can update their profile'
      });
    }

    // Allow updating specific fields
    const { bio, specialties, isAvailable } = req.body;
    const updates = {};

    if (bio !== undefined) updates.bio = bio;
    if (specialties !== undefined) updates.specialties = specialties;
    if (isAvailable !== undefined) updates.is_available = isAvailable;

    const { data: updatedArtist, error } = await supabase
      .from('artists')
      .update(updates)
      .eq('id', artist.id)
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      artist: updatedArtist
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating profile'
    });
  }
};
