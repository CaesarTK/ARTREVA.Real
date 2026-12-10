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

const os = require('os');

function resolveWritableDataDir() {
  const localDir = path.resolve(__dirname, '../../data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const probe = path.join(localDir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, '1', 'utf8');
    fs.unlinkSync(probe);
    return localDir;
  } catch (_err) {
    const tmpDir = path.join(os.tmpdir(), 'artreva-data');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    return tmpDir;
  }
}

const DATA_DIR = resolveWritableDataDir();
const GALLERY_FALLBACK_FILE = path.join(DATA_DIR, 'gallery-fallback.json');
const GALLERY_OVERRIDES_FILE = path.join(DATA_DIR, 'gallery-overrides.json');

function writeJsonAtomic(filePath, data) {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error(`Failed to persist ${path.basename(filePath)}:`, err.message);
  }
}

function readGalleryOverrides() {
  try {
    if (fs.existsSync(GALLERY_OVERRIDES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GALLERY_OVERRIDES_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          updates: parsed.updates && typeof parsed.updates === 'object' ? parsed.updates : {},
          deleted: Array.isArray(parsed.deleted) ? parsed.deleted : []
        };
      }
    }
  } catch (_err) {}
  return { updates: {}, deleted: [] };
}

function writeGalleryOverrides(overrides) {
  writeJsonAtomic(GALLERY_OVERRIDES_FILE, overrides);
}

function readFallbackGallery() {
  const overrides = readGalleryOverrides();
  const deletedSet = new Set(overrides.deleted || []);

  try {
    if (fs.existsSync(GALLERY_FALLBACK_FILE)) {
      const raw = fs.readFileSync(GALLERY_FALLBACK_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      // Keep empty array [] as intentionally empty — do not re-seed defaults once initialized
      if (Array.isArray(parsed)) {
        return parsed
          .filter(img => img && !deletedSet.has(img.id))
          .map(img => ({
            ...img,
            section: normalizeSection(img.section),
            category: img.category || 'Portraits',
            description: ''
          }));
      }
    }
  } catch (_err) {}

  const seeded = [...DEFAULT_LANDING_GALLERY, ...DEFAULT_USER_GALLERY]
    .filter(item => !deletedSet.has(item.id))
    .map(item => ({
      ...item,
      created_at: new Date().toISOString()
    }));
  writeJsonAtomic(GALLERY_FALLBACK_FILE, seeded);
  return seeded;
}

function writeFallbackGallery(items) {
  writeJsonAtomic(GALLERY_FALLBACK_FILE, items);
}

function applyOverridesAndMerge(dbItems, requestedSection) {
  const overrides = readGalleryOverrides();
  const deletedSet = new Set(overrides.deleted || []);

  const mergedDb = (dbItems || [])
    .filter(img => !deletedSet.has(img.id))
    .map(img => {
      const ov = overrides.updates[img.id];
      return {
        ...img,
        ...(ov || {}),
        section: normalizeSection((ov && ov.section) || img.section),
        category: (ov && ov.category) || img.category || 'Portraits',
        description: ''
      };
    });

  // Include any custom fallback items created when Supabase insert was unavailable
  const allIds = new Set(mergedDb.map(i => i.id));
  if (fs.existsSync(GALLERY_FALLBACK_FILE)) {
    const fallback = readFallbackGallery();
    for (const fItem of fallback) {
      if (fItem.is_custom_fallback && !allIds.has(fItem.id) && !deletedSet.has(fItem.id)) {
        mergedDb.push(fItem);
      }
    }
  }

  return formatGalleryList(mergedDb, requestedSection);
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
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  try {
    const requestedSection = req.query.section;
    const { data: images, error } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      const fallback = readFallbackGallery();
      const formatted = formatGalleryList(fallback, requestedSection);
      return res.status(200).json({
        success: true,
        images: formatted.resultImages,
        landingImages: formatted.landingImages,
        userImages: formatted.userImages
      });
    }

    const formatted = isSupabaseConfigured
      ? applyOverridesAndMerge(images || [], requestedSection)
      : formatGalleryList(images || [], requestedSection);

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

      const insertPayload = {
        section,
        title,
        category,
        description,
        image_url: imageUrl,
        sort_order: maxOrder + 1
      };

      const { data: created, error } = await supabaseAdmin
        .from('gallery_images')
        .insert(insertPayload)
        .select()
        .single();

      if (!error && created) {
        return res.status(201).json({
          success: true,
          message: `Image added to ${section === 'user' ? 'User Page Gallery' : 'Landing Page Images'}`,
          image: { ...created, category, section, description: '' }
        });
      }
    }

    // Persistent fallback if Supabase table is unavailable or lacks columns/permissions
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
      is_custom_fallback: isSupabaseConfigured ? true : undefined,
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
    const targetId = req.params.id;
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .eq('id', targetId)
      .single();

    if (!fetchErr && existing) {
      const fullUpdates = {};
      if (req.body.title !== undefined) {
        fullUpdates.title = req.body.title.trim() || existing.title;
      }
      if (req.body.category !== undefined) {
        fullUpdates.category = req.body.category.trim() || 'Portraits';
      }
      fullUpdates.description = '';
      if (req.body.section !== undefined) {
        fullUpdates.section = normalizeSection(req.body.section);
      }
      if (req.body.sort_order !== undefined && !Number.isNaN(Number(req.body.sort_order))) {
        fullUpdates.sort_order = Number(req.body.sort_order);
      }

      if (req.file) {
        const targetSection = fullUpdates.section || normalizeSection(existing.section);
        const fileName = `gallery_${targetSection}_${Date.now()}_${req.file.originalname || 'edited.jpg'}`;
        fullUpdates.image_url = await saveUploadFile('gallery', fileName, req.file);
      }

      // Only send columns that actually exist on the database row so partial Supabase schemas don't error
      const existingCols = new Set(Object.keys(existing));
      const dbUpdates = {};
      const omittedUpdates = {};
      for (const [k, v] of Object.entries(fullUpdates)) {
        if (existingCols.has(k)) {
          dbUpdates[k] = v;
        } else {
          omittedUpdates[k] = v;
        }
      }

      let dbResult = null;
      let dbError = null;
      if (Object.keys(dbUpdates).length > 0) {
        const resp = await supabaseAdmin
          .from('gallery_images')
          .update(dbUpdates)
          .eq('id', targetId)
          .select()
          .single();
        dbResult = resp.data;
        dbError = resp.error;
      }

      if (!dbError && dbResult && Object.keys(omittedUpdates).length === 0) {
        if (isSupabaseConfigured) {
          const overrides = readGalleryOverrides();
          if (overrides.updates[targetId]) {
            delete overrides.updates[targetId];
            writeGalleryOverrides(overrides);
          }
        }
        return res.status(200).json({
          success: true,
          message: 'Gallery image updated',
          image: { ...dbResult, description: '' }
        });
      }

      if (isSupabaseConfigured) {
        // Persist any omitted columns or RLS-blocked updates in overrides so GET reflects the save immediately
        const overrides = readGalleryOverrides();
        overrides.updates[targetId] = {
          ...(overrides.updates[targetId] || {}),
          ...fullUpdates,
          updated_at: new Date().toISOString()
        };
        writeGalleryOverrides(overrides);

        return res.status(200).json({
          success: true,
          message: 'Gallery image updated',
          image: { ...existing, ...(dbResult || {}), ...overrides.updates[targetId], description: '' }
        });
      }

      return res.status(400).json({
        success: false,
        message: dbError?.message || 'Unable to update gallery image'
      });
    }

    if (!isSupabaseConfigured) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    // Fallback update when Supabase table doesn't exist or holds fallback defaults
    const fallback = readFallbackGallery();
    const idx = fallback.findIndex(item => item.id === targetId);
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

    if (isSupabaseConfigured) {
      const fallback = readFallbackGallery();
      let touchedFallback = false;
      orderedIds.forEach((id, idx) => {
        const item = fallback.find(i => i.id === id);
        if (item) {
          item.sort_order = idx + 1;
          touchedFallback = true;
        }
      });
      if (touchedFallback) writeFallbackGallery(fallback);

      if (!dbUpdated) {
        const overrides = readGalleryOverrides();
        orderedIds.forEach((id, idx) => {
          overrides.updates[id] = { ...(overrides.updates[id] || {}), sort_order: idx + 1 };
        });
        writeGalleryOverrides(overrides);
      }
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
    const targetId = req.params.id;
    let removed = false;

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('gallery_images')
      .select('id')
      .eq('id', targetId)
      .single();

    if (!fetchErr && existing) {
      const { data: deletedRows, error: delErr } = await supabaseAdmin
        .from('gallery_images')
        .delete()
        .eq('id', targetId)
        .select('id');

      if (!delErr && Array.isArray(deletedRows) && deletedRows.length > 0) {
        removed = true;
      } else if (!isSupabaseConfigured && !delErr) {
        removed = true;
      }

      if (isSupabaseConfigured && (delErr || !Array.isArray(deletedRows) || deletedRows.length === 0)) {
        const overrides = readGalleryOverrides();
        if (!overrides.deleted.includes(targetId)) {
          overrides.deleted.push(targetId);
        }
        if (overrides.updates[targetId]) {
          delete overrides.updates[targetId];
        }
        writeGalleryOverrides(overrides);
        removed = true;
      }
    }

    if (isSupabaseConfigured) {
      if (fs.existsSync(GALLERY_FALLBACK_FILE)) {
        const fallback = readFallbackGallery();
        const next = fallback.filter(item => item.id !== targetId);
        if (next.length !== fallback.length) {
          writeFallbackGallery(next);
          removed = true;
        }
      }

      if (removed) {
        const overrides = readGalleryOverrides();
        if (!overrides.deleted.includes(targetId)) {
          overrides.deleted.push(targetId);
        }
        if (overrides.updates[targetId]) {
          delete overrides.updates[targetId];
        }
        writeGalleryOverrides(overrides);
      }
    }

    if (removed) {
      return res.status(200).json({
        success: true,
        message: 'Gallery image removed'
      });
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
