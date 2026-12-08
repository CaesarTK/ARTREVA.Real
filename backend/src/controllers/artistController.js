const { supabase, supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');
const { insertWithSchemaFallback, updateWithSchemaFallback } = require('../utils/supabaseHelpers');

// @desc    Submit artist application (requires signed-in account)
// @route   POST /api/artists/apply
// @access  Private
exports.applyAsArtist = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Please sign up or sign in before applying as an artist.'
      });
    }

    const { data: existingApplication } = await supabaseAdmin
      .from('artists')
      .select('id, application_status')
      .eq('user_id', userId)
      .single();

    if (existingApplication) {
      return res.status(400).json({
        success: false,
        message: `You have already submitted an artist application (status: ${existingApplication.application_status}).`
      });
    }

    // Normalize fields from both API payloads and artist-application.html form
    const fullLegalName = (req.body.fullLegalName || '').trim();
    const dateOfBirth = (req.body.dateOfBirth || '').trim();
    const emailAddress = (req.body.emailAddress || req.user?.email || '').trim();
    const phoneNumber = (req.body.phoneNumber || '').trim();
    const state = (req.body.state || req.body.cityState || '').trim();
    const address = (req.body.address || req.body.fullAddress || '').trim();
    const yearsOfExperience = req.body.yearsOfExperience ?? req.body.yearsExperience;
    const completedOrders = req.body.completedOrders ?? req.body.orderCapacity ?? '0';
    const bankName = (req.body.bankName || '').trim();
    const accountNumber = (req.body.accountNumber || '').trim();
    const accountName = (req.body.accountName || '').trim();
    const signature = (req.body.signature || '').trim();
    const signatureDate = (req.body.signatureDate || '').trim();
    const applicantName = (req.body.applicantName || fullLegalName || '').trim();
    const artistName = (req.body.artistName || fullLegalName || accountName || 'Artist').trim();

    const rawArtTypes = req.body.artType;
    const artTypes = Array.isArray(rawArtTypes)
      ? rawArtTypes.map(v => String(v).trim()).filter(Boolean)
      : (rawArtTypes ? [String(rawArtTypes).trim()] : []);
    const artTypeOther = (req.body.artTypeOther || '').trim();
    const mainMedium = (req.body.mainMedium || '').trim();
    const aboutWork = (req.body.aboutWork || '').trim();
    const sizingPricing = (req.body.sizingPricing || '').trim();
    const instagramLink = (req.body.instagramLink || '').trim();
    const tiktokLink = (req.body.tiktokLink || '').trim();
    const websiteLink = (req.body.websiteLink || '').trim();

    const declarations = {};
    for (let i = 1; i <= 8; i++) {
      declarations[`declaration${i}`] = Boolean(req.body[`declaration${i}`]);
    }

    const applicationFormSnapshot = {
      fullLegalName,
      artistName,
      dateOfBirth,
      phoneNumber,
      emailAddress,
      cityState: state,
      fullAddress: address,
      bankName,
      accountNumber,
      accountName,
      artTypes,
      artTypeOther,
      mainMedium,
      yearsExperience: parseInt(yearsOfExperience, 10) || 0,
      aboutWork,
      sizingPricing,
      orderCapacity: parseInt(completedOrders, 10) || 0,
      portfolioConfirm1: Boolean(req.body.portfolioConfirm1),
      portfolioConfirm2: Boolean(req.body.portfolioConfirm2),
      portfolioConfirm3: Boolean(req.body.portfolioConfirm3),
      instagramLink,
      tiktokLink,
      websiteLink,
      declarations,
      applicantName,
      signature,
      signatureDate
    };

    if (!phoneNumber || !state || !address || yearsOfExperience === undefined || yearsOfExperience === '' || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields'
      });
    }

    if (accountNumber && !/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Account number must be 10 digits'
      });
    }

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
      try {
        const fileName = `${userId}_${Date.now()}_${file.originalname}`;
        const url = await saveUploadFile('portfolios', fileName, file);
        portfolioImages.push(url);
      } catch (uploadError) {
        console.error('Image upload error:', uploadError);
      }
    }

    for (const file of uploadedVideos) {
      try {
        const fileName = `${userId}_${Date.now()}_${file.originalname}`;
        const url = await saveUploadFile('portfolios', fileName, file);
        portfolioVideos.push(url);
      } catch (uploadError) {
        console.error('Video upload error:', uploadError);
      }
    }

    const coreInsert = {
      user_id: userId,
      phone_number: phoneNumber,
      state,
      address,
      years_of_experience: parseInt(yearsOfExperience, 10) || 0,
      completed_orders: parseInt(completedOrders, 10) || 0,
      bank_name: bankName || 'Not required',
      account_number: /^\d{10}$/.test(accountNumber) ? accountNumber : '0000000000',
      account_name: accountName || fullLegalName || artistName || 'Artist',
      signature,
      bio: aboutWork,
      specialties: mainMedium ? [mainMedium] : [],
      is_available: true,
      application_status: 'pending'
    };

    const extendedInsert = {
      ...coreInsert,
      artist_name: artistName,
      starting_price: parseInt(req.body.startingPrice, 10) || 25000,
      turnaround: req.body.turnaround || '1-2 weeks',
      artist_activated: false,
      application_form: applicationFormSnapshot
    };

    const { data: artist, error } = await insertWithSchemaFallback(
      supabaseAdmin,
      'artists',
      extendedInsert
    );

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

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
      message: 'Application submitted successfully. You will receive an update in Messages once reviewed.',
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

// @desc    User accepts approval update to switch profile to an Artist Page
// @route   POST /api/artists/accept-update
// @access  Private
exports.acceptArtistUpdate = async (req, res) => {
  try {
    const userId = req.user.id;

    const { data: artist, error: fetchErr } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (fetchErr || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist application not found'
      });
    }

    if (artist.application_status !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Your artist application must be approved before activating your artist page.'
      });
    }

    await updateWithSchemaFallback(
      supabaseAdmin,
      'artists',
      { artist_activated: true, is_available: true },
      'id',
      artist.id
    );

    await supabaseAdmin
      .from('user_profiles')
      .update({ role: 'artist' })
      .eq('id', userId);

    // Mark approval message(s) as accepted
    const { data: msgs } = await supabaseAdmin
      .from('messages')
      .select('*')
      .eq('recipient_id', userId);

    for (const m of (msgs || [])) {
      if (m.type === 'artist_approval' && m.action_status === 'pending') {
        await supabaseAdmin
          .from('messages')
          .update({ action_status: 'accepted', is_read: true })
          .eq('id', m.id);
      }
    }

    const { data: profile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name, role')
      .eq('id', userId)
      .single();

    res.status(200).json({
      success: true,
      message: 'Your account has been updated to an Artist Page!',
      user: {
        id: userId,
        fullName: profile?.full_name || artist.artist_name || 'Artist',
        email: req.user.email,
        role: 'artist',
        isEmailVerified: Boolean(req.user.email_confirmed_at)
      },
      artist: {
        ...artist,
        artist_activated: true
      }
    });
  } catch (error) {
    console.error('Accept artist update error:', error);
    res.status(500).json({
      success: false,
      message: 'Error activating artist profile'
    });
  }
};

// @desc    User declines approval update and keeps regular user account
// @route   POST /api/artists/reject-update
// @access  Private
exports.rejectArtistUpdate = async (req, res) => {
  try {
    const userId = req.user.id;

    const { data: artist, error: fetchErr } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (fetchErr || !artist) {
      return res.status(404).json({
        success: false,
        message: 'Artist application not found'
      });
    }

    await updateWithSchemaFallback(
      supabaseAdmin,
      'artists',
      { artist_activated: false, is_available: false },
      'id',
      artist.id
    );

    await supabaseAdmin
      .from('user_profiles')
      .update({ role: 'client' })
      .eq('id', userId);

    const { data: msgs } = await supabaseAdmin
      .from('messages')
      .select('*')
      .eq('recipient_id', userId);

    for (const m of (msgs || [])) {
      if (m.type === 'artist_approval' && m.action_status === 'pending') {
        await supabaseAdmin
          .from('messages')
          .update({ action_status: 'rejected', is_read: true })
          .eq('id', m.id);
      }
    }

    const { data: profile } = await supabaseAdmin
      .from('user_profiles')
      .select('full_name, role')
      .eq('id', userId)
      .single();

    res.status(200).json({
      success: true,
      message: 'Artist invitation declined. Your account remains a client account.',
      user: {
        id: userId,
        fullName: profile?.full_name || req.user.user_metadata?.full_name || 'User',
        email: req.user.email,
        role: 'client',
        isEmailVerified: Boolean(req.user.email_confirmed_at)
      },
      artist: {
        ...artist,
        artist_activated: false,
        approval_action_status: 'rejected'
      }
    });
  } catch (error) {
    console.error('Reject artist update error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating artist invitation status'
    });
  }
};

// @desc    Get artist application status
// @route   GET /api/artists/application
// @access  Private
exports.getApplicationStatus = async (req, res) => {
  try {
    const { data: artist, error } = await supabaseAdmin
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

    // Derive artist_activated from user_profiles.role when column is absent in Supabase schema
    let isActivated = artist.artist_activated;
    if (isActivated === undefined) {
      const { data: prof } = await supabaseAdmin
        .from('user_profiles')
        .select('role')
        .eq('id', req.user.id)
        .single();
      isActivated = Boolean(prof?.role === 'artist');
      artist.artist_activated = isActivated;
    }

    let approvalActionStatus = isActivated ? 'accepted' : 'pending';

    // Ensure existing approved-but-unactivated artists always have their interactive approval message
    if (artist.application_status === 'approved') {
      try {
        const { data: existingMsgs } = await supabaseAdmin
          .from('messages')
          .select('id, type, action_status')
          .eq('recipient_id', req.user.id);

        const approvalMsg = (existingMsgs || []).find(m => m.type === 'artist_approval');
        if (approvalMsg) {
          approvalActionStatus = approvalMsg.action_status || approvalActionStatus;
        } else if (isActivated === false) {
          await supabaseAdmin.from('messages').insert({
            recipient_id: req.user.id,
            recipient_name: artist.artist_name || artist.account_name || 'Artist',
            sender_id: artist.approved_by || 'system',
            sender_name: 'Artreva Team',
            type: 'artist_approval',
            title: 'Artist Application Approved!',
            body: 'Congratulations, you are approved to be an artist on Artreva. Welcome on board!',
            metadata: { artistId: artist.id },
            action_status: 'pending',
            is_read: false
          });
        }
      } catch (_e) {}
    }

    artist.approval_action_status = approvalActionStatus;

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

// @desc    Get signed-in artist's studio data (profile, works, requests, messages)
// @route   GET /api/artists/studio/me
// @access  Private (Artist only)
exports.getMyArtistStudio = async (req, res) => {
  try {
    const { data: artist, error } = await supabaseAdmin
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
        message: 'Artist profile not found'
      });
    }

    const [{ data: artworks }, { data: commissions }, { data: received }, { data: sent }] = await Promise.all([
      supabaseAdmin.from('artworks').select('*').eq('artist_id', artist.id).order('created_at', { ascending: false }),
      supabaseAdmin.from('commissions').select('*').eq('artist_id', artist.id).order('created_at', { ascending: false }),
      supabaseAdmin.from('messages').select('*').eq('recipient_id', req.user.id).order('created_at', { ascending: false }),
      supabaseAdmin.from('messages').select('*').eq('sender_id', req.user.id).order('created_at', { ascending: false })
    ]);

    const msgMap = new Map();
    for (const m of [...(received || []), ...(sent || [])]) {
      msgMap.set(m.id, m);
    }
    const messages = Array.from(msgMap.values()).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );

    res.status(200).json({
      success: true,
      artist,
      artworks: artworks || [],
      commissions: commissions || [],
      messages
    });
  } catch (error) {
    console.error('Get artist studio error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading artist studio'
    });
  }
};

// @desc    Upload / post a new work with category, sizes, price, and description
// @route   POST /api/artists/works
// @access  Private (Artist only)
exports.uploadArtwork = async (req, res) => {
  try {
    const { data: artist } = await supabaseAdmin
      .from('artists')
      .select('*')
      .eq('user_id', req.user.id)
      .single();

    if (!artist || artist.application_status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved artists can post works'
      });
    }

    const title = (req.body.title || '').trim();
    const category = (req.body.category || '').trim();
    const description = (req.body.description || '').trim();
    const turnaround = (req.body.turnaround || artist.turnaround || '1-2 weeks').trim();
    const price = parseInt(req.body.price, 10);

    let sizes = req.body.sizes;
    if (typeof sizes === 'string') {
      try {
        sizes = JSON.parse(sizes);
      } catch (_e) {
        sizes = sizes.split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    if (!Array.isArray(sizes) || sizes.length === 0) {
      sizes = ['A4', 'A3'];
    }

    if (!title || !category || !description || Number.isNaN(price) || price <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Please provide title, category, valid price, and description'
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please attach an artwork image or process video'
      });
    }

    const fileName = `work_${artist.id}_${Date.now()}_${req.file.originalname}`;
    const mediaUrl = await saveUploadFile('works', fileName, req.file);
    const mediaType = req.file.mimetype?.startsWith('video/') ? 'video' : 'image';

    const { data: artwork, error } = await supabaseAdmin
      .from('artworks')
      .insert({
        artist_id: artist.id,
        user_id: req.user.id,
        title,
        category,
        sizes,
        price,
        turnaround,
        description,
        media_url: mediaUrl,
        media_type: mediaType
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    // Update artist starting_price if this work is lower or unset
    if (!artist.starting_price || price < artist.starting_price) {
      await updateWithSchemaFallback(
        supabaseAdmin,
        'artists',
        { starting_price: price },
        'id',
        artist.id
      );
    }

    res.status(201).json({
      success: true,
      message: 'Artwork posted successfully',
      artwork
    });
  } catch (error) {
    console.error('Upload artwork error:', error);
    res.status(500).json({
      success: false,
      message: 'Error posting artwork'
    });
  }
};

// @desc    Delete an artwork posted by the signed-in artist
// @route   DELETE /api/artists/works/:workId
// @access  Private (Artist only)
exports.deleteArtwork = async (req, res) => {
  try {
    const { data: existing } = await supabaseAdmin
      .from('artworks')
      .select('*')
      .eq('id', req.params.workId)
      .single();

    if (!existing || existing.user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Artwork not found'
      });
    }

    await supabaseAdmin.from('artworks').delete().eq('id', req.params.workId);

    res.status(200).json({
      success: true,
      message: 'Artwork removed'
    });
  } catch (error) {
    console.error('Delete artwork error:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing artwork'
    });
  }
};

// @desc    Get all approved & active artists (with optional category & search filters)
// @route   GET /api/artists
// @access  Public
exports.getAllArtists = async (req, res) => {
  try {
    const { page = 1, limit = 50, sortBy = 'rating', category, search } = req.query;

    const { data: artists, error } = await supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `)
      .eq('application_status', 'approved')
      .eq('is_available', true)
      .order(sortBy === 'rating' ? 'rating' : 'created_at', { ascending: false });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    const userIds = [...new Set((artists || []).map(a => a.user_id).filter(Boolean))];
    const profileMap = new Map();
    const restrictedUserIds = new Set();
    if (userIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('*')
        .in('id', userIds);
      (profiles || []).forEach(p => {
        profileMap.set(p.id, p);
        if (p.status === 'suspended' || p.status === 'deactivated') {
          restrictedUserIds.add(p.id);
        }
      });

      if (supabaseAdmin.auth?.admin?.listUsers) {
        try {
          const { data: usersData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
          (usersData?.users || []).forEach(u => {
            const st = u.user_metadata?.account_status;
            const banned = u.banned_until && new Date(u.banned_until) > new Date();
            if (st === 'suspended' || st === 'deactivated' || banned) {
              restrictedUserIds.add(u.id);
            }
          });
        } catch (_e) {}
      }
    }

    const { data: allArtworks } = await supabaseAdmin
      .from('artworks')
      .select('*')
      .order('created_at', { ascending: false });

    const artworksByArtist = new Map();
    for (const w of (allArtworks || [])) {
      if (!artworksByArtist.has(w.artist_id)) artworksByArtist.set(w.artist_id, []);
      artworksByArtist.get(w.artist_id).push(w);
    }

    let enrichedArtists = (artists || [])
      .filter(a => {
        const prof = profileMap.get(a.user_id);
        const activated = a.artist_activated === true ||
          (a.artist_activated === undefined && (!prof || prof.role === 'artist'));
        return (
          activated &&
          a.account_status !== 'suspended' &&
          a.account_status !== 'deactivated' &&
          !restrictedUserIds.has(a.user_id)
        );
      })
      .map(a => {
        const prof = profileMap.get(a.user_id);
        const works = a.artworks || artworksByArtist.get(a.id) || [];
        return {
          ...a,
          artworks: works,
          user_profiles: a.user_profiles || (prof ? { full_name: prof.full_name } : { full_name: a.artist_name || a.account_name || 'Artist' })
        };
      });

    if (category && category.toLowerCase() !== 'all') {
      const catLower = category.toLowerCase();
      enrichedArtists = enrichedArtists.filter(a => {
        const hasWorkInCat = (a.artworks || []).some(w => (w.category || '').toLowerCase() === catLower);
        const hasSpec = (a.specialties || []).some(s => s.toLowerCase().includes(catLower));
        return hasWorkInCat || hasSpec;
      });
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      enrichedArtists = enrichedArtists.filter(a => {
        const name = (a.artist_name || a.user_profiles?.full_name || a.account_name || '').toLowerCase();
        const state = (a.state || '').toLowerCase();
        const bio = (a.bio || '').toLowerCase();
        const specs = (a.specialties || []).join(' ').toLowerCase();
        const worksText = (a.artworks || []).map(w => `${w.title} ${w.category} ${w.description} ${(w.sizes || []).join(' ')}`).join(' ').toLowerCase();
        return name.includes(q) || state.includes(q) || bio.includes(q) || specs.includes(q) || worksText.includes(q);
      });
    }

    const parsedLimit = Math.max(1, parseInt(limit, 10) || 50);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const offset = (parsedPage - 1) * parsedLimit;
    const paged = enrichedArtists.slice(offset, offset + parsedLimit);

    res.status(200).json({
      success: true,
      artists: paged,
      totalPages: Math.ceil(enrichedArtists.length / parsedLimit),
      currentPage: parsedPage,
      totalArtists: enrichedArtists.length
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
    const { data: artist, error } = await supabaseAdmin
      .from('artists')
      .select(`
        *,
        portfolio_files(*)
      `)
      .eq('id', req.params.id)
      .eq('application_status', 'approved')
      .single();

    if (
      error ||
      !artist ||
      artist.is_available === false ||
      artist.account_status === 'suspended' ||
      artist.account_status === 'deactivated'
    ) {
      return res.status(404).json({
        success: false,
        message: 'Artist not found'
      });
    }

    // Cross-check user account status in case artist was suspended via Users table
    if (artist.user_id && supabaseAdmin.auth?.admin?.getUserById) {
      try {
        const { data: uData } = await supabaseAdmin.auth.admin.getUserById(artist.user_id);
        const u = uData?.user;
        const st = u?.user_metadata?.account_status;
        const banned = u?.banned_until && new Date(u.banned_until) > new Date();
        if (st === 'suspended' || st === 'deactivated' || banned) {
          return res.status(404).json({
            success: false,
            message: 'Artist not found'
          });
        }
      } catch (_e) {}
    }

    let profile = artist.user_profiles;
    if (!profile && artist.user_id) {
      const { data: prof } = await supabaseAdmin
        .from('user_profiles')
        .select('full_name')
        .eq('id', artist.user_id)
        .single();
      profile = prof ? { full_name: prof.full_name } : { full_name: artist.artist_name || artist.account_name || 'Artist' };
    }

    const { data: artworks } = await supabaseAdmin
      .from('artworks')
      .select('*')
      .eq('artist_id', artist.id)
      .order('created_at', { ascending: false });

    res.status(200).json({
      success: true,
      artist: {
        ...artist,
        artworks: artist.artworks || artworks || [],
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
    const { data: artist } = await supabaseAdmin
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

    const { artistName, bio, specialties, state, startingPrice, turnaround, isAvailable } = req.body;
    const updates = {};

    if (artistName !== undefined) updates.artist_name = artistName;
    if (bio !== undefined) updates.bio = bio;
    if (specialties !== undefined) updates.specialties = Array.isArray(specialties) ? specialties : [specialties].filter(Boolean);
    if (state !== undefined) updates.state = state;
    if (startingPrice !== undefined && !Number.isNaN(parseInt(startingPrice, 10))) {
      updates.starting_price = parseInt(startingPrice, 10);
    }
    if (turnaround !== undefined) updates.turnaround = turnaround;
    if (isAvailable !== undefined) updates.is_available = isAvailable;

    const { data: updatedArtist, error } = await updateWithSchemaFallback(
      supabaseAdmin,
      'artists',
      updates,
      'id',
      artist.id
    );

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
