const { supabase, supabaseAdmin } = require('../config/supabase');

// @desc    Submit artist application
// @route   POST /api/artists/apply
// @access  Private
exports.applyAsArtist = async (req, res) => {
  try {
    const userId = req.user.id;

    // Check if user already has an application
    const { data: existingApplication } = await supabase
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

    // Validate required fields
    const {
      phoneNumber,
      state,
      address,
      yearsOfExperience,
      completedOrders,
      bankName,
      accountNumber,
      accountName,
      signature
    } = req.body;

    if (!phoneNumber || !state || !address || !yearsOfExperience || 
        !completedOrders || !bankName || !accountNumber || !accountName || !signature) {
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

    // Check if files were uploaded
    if (!req.files || !req.files.portfolioImages || req.files.portfolioImages.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please upload at least one portfolio image'
      });
    }

    // Upload files to Supabase Storage
    const portfolioImages = [];
    const portfolioVideos = [];

    // Upload images
    for (const file of req.files.portfolioImages) {
      const fileName = `${userId}_${Date.now()}_${file.originalname}`;
      const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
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

    // Upload videos if provided
    if (req.files.portfolioVideos) {
      for (const file of req.files.portfolioVideos) {
        const fileName = `${userId}_${Date.now()}_${file.originalname}`;
        const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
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
    }

    // Create artist application
    const { data: artist, error } = await supabase
      .from('artists')
      .insert({
        user_id: userId,
        phone_number: phoneNumber,
        state,
        address,
        years_of_experience: parseInt(yearsOfExperience),
        completed_orders: parseInt(completedOrders),
        bank_name: bankName,
        account_number: accountNumber,
        account_name: accountName,
        signature,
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

    // Insert portfolio files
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

    await supabase.from('portfolio_files').insert(portfolioEntries);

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
        user_profiles!inner(full_name),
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

    res.status(200).json({
      success: true,
      artists,
      totalPages: Math.ceil(count / limit),
      currentPage: parseInt(page),
      totalArtists: count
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
        user_profiles!inner(full_name),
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

    res.status(200).json({
      success: true,
      artist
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
