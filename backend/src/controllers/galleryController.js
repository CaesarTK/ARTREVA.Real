const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');

function normalizeSection(val) {
  return val === 'user' ? 'user' : 'landing';
}

const DEFAULT_LANDING_GALLERY = [
  {
    id: 'gallery-1',
    section: 'landing',
    title: 'Grace in Graphite',
    category: 'Portraits',
    description: '',
    image_url: '/assets/landing-portfolio-1.jpeg',
    sort_order: 1
  },
  {
    id: 'gallery-2',
    section: 'landing',
    title: 'Tethered Hands',
    category: 'Portraits',
    description: '',
    image_url: '/assets/landing-portfolio-2.png',
    sort_order: 2
  },
  {
    id: 'gallery-3',
    section: 'landing',
    title: 'Radiant Smile',
    category: 'Portraits',
    description: '',
    image_url: '/assets/landing-portfolio-3.jpg',
    sort_order: 3
  },
  {
    id: 'gallery-4',
    section: 'landing',
    title: 'Soulful Gaze',
    category: 'Portraits',
    description: '',
    image_url: '/assets/landing-portfolio-4.png',
    sort_order: 4
  }
];

const DEFAULT_USER_GALLERY = DEFAULT_LANDING_GALLERY.map((item, i) => ({
  ...item,
  id: `user-gallery-${i + 1}`,
  section: 'user'
}));

const GALLERY_FALLBACK_FILE = path.resolve(__dirname, '../../data/gallery-fallback.json');

function readFallbackGallery() {
  try {
    if (fs.existsSync(GALLERY_FALLBACK_FILE)) {
      const raw = fs.readFileSync(GALLERY_FALLBACK_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(img => ({
          ...img,
          section: normalizeSection(img.section),
          category: img.category || 'Portraits',
          description: ''
        }));
      }
    }
  } catch (_err) {}
  const seeded = [...DEFAULT_LANDING_GALLERY, ...DEFAULT_USER_GALLERY].map(item => ({
    ...item,
    created_at: new Date().toISOString()
  }));
  writeFallbackGallery(seeded);
  return seeded;
}

function writeFallbackGallery(items) {
  try {
    const dir = path.dirname(GALLERY_FALLBACK_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${GALLERY_FALLBACK_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmp, GALLERY_FALLBACK_FILE);
  } catch (err) {
    console.error('Failed to persist fallback gallery:', err.message);
  }
}

function formatGalleryList(items, requestedSection) {
  const normalized = (items || [])
    .map(img => ({
      ...img,
      section: normalizeSection(img.section),
      category: img.category || 'Portraits',
      description: ''
    }))
    .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));

  const landingImages = normalized.filter(img => img.section === 'landing');
  const userImages = normalized.filter(img => img.section === 'user');
  const resultImages = requestedSection
    ? normalized.filter(img => img.section === normalizeSection(requestedSection))
    : normalized;

  return { resultImages, landingImages, userImages };
}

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

    if (error || (isSupabaseConfigured && (!images || images.length === 0))) {
      const fallback = readFallbackGallery();
      const formatted = formatGalleryList(fallback, requestedSection);
      return res.status(200).json({
        success: true,
        images: formatted.resultImages,
        landingImages: formatted.landingImages,
        userImages: formatted.userImages
      });
    }

    const formatted = formatGalleryList(images, requestedSection);
    res.status(200).json({
      success: true,
      images: formatted.resultImages,
      landingImages: formatted.landingImages,
      userImages: formatted.userImages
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
    const description = '';

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file to upload'
      });
    }

    const fileName = `gallery_${section}_${Date.now()}_${req.file.originalname || 'upload.jpg'}`;
    const imageUrl = await saveUploadFile('gallery', fileName, req.file);

    const { data: existing, error: listErr } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .order('sort_order', { ascending: false });

    if (!listErr) {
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

      if (!error && created) {
        return res.status(201).json({
          success: true,
          message: `Image added to ${section === 'user' ? 'User Page Gallery' : 'Landing Page Images'}`,
          image: { ...created, description: '' }
        });
      }
    }

    // Persistent fallback if Supabase table is unavailable
    const fallback = readFallbackGallery();
    const sectionItems = fallback.filter(img => img.section === section);
    const maxOrder = sectionItems.reduce((max, item) => Math.max(max, Number(item.sort_order || 0)), 0);
    const createdFallback = {
      id: `user-gallery-${crypto.randomUUID().slice(0, 8)}`,
      section,
      title,
      category,
      description: '',
      image_url: imageUrl,
      sort_order: maxOrder + 1,
      created_at: new Date().toISOString()
    };
    fallback.push(createdFallback);
    writeFallbackGallery(fallback);

    res.status(201).json({
      success: true,
      message: `Image added to ${section === 'user' ? 'User Page Gallery' : 'Landing Page Images'}`,
      image: createdFallback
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

    if (!fetchErr && existing) {
      const updates = {};
      if (req.body.title !== undefined) {
        updates.title = req.body.title.trim() || existing.title;
      }
      if (req.body.category !== undefined) {
        updates.category = req.body.category.trim() || 'Portraits';
      }
      updates.description = '';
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

      if (!error && updated) {
        return res.status(200).json({
          success: true,
          message: 'Gallery image updated',
          image: { ...updated, description: '' }
        });
      }

      if (!isSupabaseConfigured) {
        return res.status(400).json({
          success: false,
          message: error?.message || 'Unable to update gallery image'
        });
      }
    }

    if (!isSupabaseConfigured) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    // Fallback update when Supabase table doesn't exist or holds fallback defaults
    const fallback = readFallbackGallery();
    const idx = fallback.findIndex(item => item.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    const current = fallback[idx];
    let nextImageUrl = current.image_url;
    if (req.file) {
      const targetSection = req.body.section ? normalizeSection(req.body.section) : current.section;
      const fileName = `gallery_${targetSection}_${Date.now()}_${req.file.originalname || 'edited.jpg'}`;
      nextImageUrl = await saveUploadFile('gallery', fileName, req.file);
    }

    const nextItem = {
      ...current,
      title: req.body.title !== undefined ? (req.body.title.trim() || current.title) : current.title,
      category: req.body.category !== undefined ? (req.body.category.trim() || 'Portraits') : current.category,
      description: '',
      section: req.body.section !== undefined ? normalizeSection(req.body.section) : current.section,
      sort_order: req.body.sort_order !== undefined && !Number.isNaN(Number(req.body.sort_order))
        ? Number(req.body.sort_order)
        : current.sort_order,
      image_url: nextImageUrl,
      updated_at: new Date().toISOString()
    };

    fallback[idx] = nextItem;
    writeFallbackGallery(fallback);

    res.status(200).json({
      success: true,
      message: 'Gallery image updated',
      image: nextItem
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

    let dbUpdated = false;
    for (let idx = 0; idx < orderedIds.length; idx++) {
      const { error } = await supabaseAdmin
        .from('gallery_images')
        .update({ sort_order: idx + 1 })
        .eq('id', orderedIds[idx]);
      if (!error) dbUpdated = true;
    }

    if (!dbUpdated && isSupabaseConfigured) {
      const fallback = readFallbackGallery();
      orderedIds.forEach((id, idx) => {
        const item = fallback.find(i => i.id === id);
        if (item) item.sort_order = idx + 1;
      });
      writeFallbackGallery(fallback);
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
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('gallery_images')
      .select('id')
      .eq('id', req.params.id)
      .single();

    if (!fetchErr && existing) {
      await supabaseAdmin
        .from('gallery_images')
        .delete()
        .eq('id', req.params.id);

      return res.status(200).json({
        success: true,
        message: 'Gallery image removed'
      });
    }

    if (isSupabaseConfigured) {
      const fallback = readFallbackGallery();
      const next = fallback.filter(item => item.id !== req.params.id);
      if (next.length !== fallback.length) {
        writeFallbackGallery(next);
        return res.status(200).json({
          success: true,
          message: 'Gallery image removed'
        });
      }
    }

    return res.status(404).json({
      success: false,
      message: 'Gallery image not found'
    });
  } catch (error) {
    console.error('Delete gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing gallery image'
    });
  }
};
