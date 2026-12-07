const { supabaseAdmin } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');

function normalizeSection(val) {
  return val === 'user' ? 'user' : 'landing';
}

const DEFAULT_LANDING_GALLERY = [
  {
    id: 'gallery-1',
    section: 'landing',
    title: 'Hyper-realistic Portrait 1',
    category: 'Portraits',
    description: 'Hand-drawn portrait featured on the landing hero.',
    image_url: '/assets/landing-portfolio-1.jpeg',
    sort_order: 1
  },
  {
    id: 'gallery-2',
    section: 'landing',
    title: 'Hyper-realistic Portrait 2',
    category: 'Portraits',
    description: 'Fine pencil and charcoal portrait commission.',
    image_url: '/assets/landing-portfolio-2.png',
    sort_order: 2
  },
  {
    id: 'gallery-3',
    section: 'landing',
    title: 'Hyper-realistic Portrait 3',
    category: 'Portraits',
    description: 'Detailed expressive hand-drawn artwork.',
    image_url: '/assets/landing-portfolio-3.jpg',
    sort_order: 3
  },
  {
    id: 'gallery-4',
    section: 'landing',
    title: 'Hyper-realistic Portrait 4',
    category: 'Portraits',
    description: 'Custom monochrome portrait work.',
    image_url: '/assets/landing-portfolio-4.png',
    sort_order: 4
  }
];

const DEFAULT_USER_GALLERY = DEFAULT_LANDING_GALLERY.map((item, i) => ({
  ...item,
  id: `user-gallery-${i + 1}`,
  section: 'user'
}));

// @desc    Get gallery images (optionally filtered by section: landing | user)
// @route   GET /api/gallery?section=landing|user
// @access  Public / Admin
exports.getGalleryImages = async (req, res) => {
  try {
    const requestedSection = req.query.section;
    const { data: images, error } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      const landingFallback = DEFAULT_LANDING_GALLERY;
      const userFallback = DEFAULT_USER_GALLERY;
      const allFallback = [...landingFallback, ...userFallback];
      const resultImages = requestedSection
        ? (normalizeSection(requestedSection) === 'user' ? userFallback : landingFallback)
        : allFallback;
      return res.status(200).json({
        success: true,
        images: resultImages,
        landingImages: landingFallback,
        userImages: userFallback
      });
    }

    const normalized = (images || []).map(img => ({
      ...img,
      section: normalizeSection(img.section),
      category: img.category || 'Portraits',
      description: img.description || ''
    }));

    const landingImages = normalized.filter(img => img.section === 'landing');
    const userImages = normalized.filter(img => img.section === 'user');

    const resultImages = requestedSection
      ? normalized.filter(img => img.section === normalizeSection(requestedSection))
      : normalized;

    res.status(200).json({
      success: true,
      images: resultImages,
      landingImages,
      userImages
    });
  } catch (error) {
    console.error('Get gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading gallery images'
    });
  }
};

// @desc    Add a new gallery image via file upload (Admin)
// @route   POST /api/admin/gallery
// @access  Private (Admin)
exports.addGalleryImage = async (req, res) => {
  try {
    const section = normalizeSection(req.body.section);
    const title = (req.body.title || 'Featured Artwork').trim();
    const category = (req.body.category || 'Portraits').trim();
    const description = (req.body.description || '').trim();

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file to upload'
      });
    }

    const fileName = `gallery_${section}_${Date.now()}_${req.file.originalname || 'upload.jpg'}`;
    const imageUrl = await saveUploadFile('gallery', fileName, req.file);

    const { data: existing } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .order('sort_order', { ascending: false });

    const sectionItems = (existing || []).filter(img => normalizeSection(img.section) === section);
    const maxOrder = sectionItems.reduce((max, item) => Math.max(max, Number(item.sort_order || 0)), 0);

    const { data: created, error } = await supabaseAdmin
      .from('gallery_images')
      .insert({
        section,
        title,
        category,
        description,
        image_url: imageUrl,
        sort_order: maxOrder + 1
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(201).json({
      success: true,
      message: `Image added to ${section === 'user' ? 'User Page Gallery' : 'Landing Page Images'}`,
      image: created
    });
  } catch (error) {
    console.error('Add gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error adding gallery image'
    });
  }
};

// @desc    Edit / replace a gallery image (Admin)
// @route   PUT /api/admin/gallery/:id
// @access  Private (Admin)
exports.updateGalleryImage = async (req, res) => {
  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !existing) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    const updates = {};
    if (req.body.title !== undefined) {
      updates.title = req.body.title.trim() || existing.title;
    }
    if (req.body.category !== undefined) {
      updates.category = req.body.category.trim() || 'Portraits';
    }
    if (req.body.description !== undefined) {
      updates.description = req.body.description.trim();
    }
    if (req.body.section !== undefined) {
      updates.section = normalizeSection(req.body.section);
    }
    if (req.body.sort_order !== undefined && !Number.isNaN(Number(req.body.sort_order))) {
      updates.sort_order = Number(req.body.sort_order);
    }

    if (req.file) {
      const targetSection = updates.section || normalizeSection(existing.section);
      const fileName = `gallery_${targetSection}_${Date.now()}_${req.file.originalname || 'edited.jpg'}`;
      updates.image_url = await saveUploadFile('gallery', fileName, req.file);
    }

    const { data: updated, error } = await supabaseAdmin
      .from('gallery_images')
      .update(updates)
      .eq('id', req.params.id)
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
      message: 'Gallery image updated',
      image: updated
    });
  } catch (error) {
    console.error('Update gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating gallery image'
    });
  }
};

// @desc    Reorder gallery images within a section (Admin)
// @route   PUT /api/admin/gallery/reorder
// @access  Private (Admin)
exports.reorderGalleryImages = async (req, res) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'orderedIds array is required'
      });
    }

    for (let idx = 0; idx < orderedIds.length; idx++) {
      await supabaseAdmin
        .from('gallery_images')
        .update({ sort_order: idx + 1 })
        .eq('id', orderedIds[idx]);
    }

    res.status(200).json({
      success: true,
      message: 'Gallery order updated'
    });
  } catch (error) {
    console.error('Reorder gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error reordering gallery images'
    });
  }
};

// @desc    Remove a gallery image (Admin)
// @route   DELETE /api/admin/gallery/:id
// @access  Private (Admin)
exports.deleteGalleryImage = async (req, res) => {
  try {
    const { data: existing } = await supabaseAdmin
      .from('gallery_images')
      .select('id')
      .eq('id', req.params.id)
      .single();

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    await supabaseAdmin
      .from('gallery_images')
      .delete()
      .eq('id', req.params.id);

    res.status(200).json({
      success: true,
      message: 'Gallery image removed'
    });
  } catch (error) {
    console.error('Delete gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing gallery image'
    });
  }
};
