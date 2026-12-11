const crypto = require('crypto');
const { writeJson } = require('../utils/appStore');
const {
  LANDING_MANIFEST_KEY,
  USER_GALLERY_MANIFEST_KEY,
  GALLERY_BUCKET,
  LANDING_PREFIX,
  withLandingLock,
  extractStoragePathFromUrl,
  uploadToCollectionStorage,
  removeStorageIfUnreferenced,
  loadOrMigrateLandingManifest
} = require('../utils/imageCollections');

function setNoStoreHeaders(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

function sortLandingItems(items) {
  return (items || []).slice().sort((a, b) => (Number(a.order) || 9999) - (Number(b.order) || 9999));
}

// @desc    Get enabled landing page images for the public landing page
// @route   GET /api/landing-images
// @access  Public
exports.getPublicLandingImages = async (req, res) => {
  try {
    setNoStoreHeaders(res);
    const manifest = await loadOrMigrateLandingManifest();
    const items = sortLandingItems(manifest.items).filter(item => item.enabled !== false);

    res.status(200).json({
      success: true,
      collection: 'landing',
      items,
      updatedAt: manifest.updatedAt
    });
  } catch (error) {
    console.error('Get public landing images error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching landing page images'
    });
  }
};

// @desc    Get all landing page images (including disabled) for Admin
// @route   GET /api/landing-images/admin
// @access  Private (Admin)
exports.getAdminLandingImages = async (req, res) => {
  try {
    setNoStoreHeaders(res);
    const manifest = await loadOrMigrateLandingManifest();
    const items = sortLandingItems(manifest.items);

    res.status(200).json({
      success: true,
      collection: 'landing',
      items,
      updatedAt: manifest.updatedAt
    });
  } catch (error) {
    console.error('Get admin landing images error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching landing page images'
    });
  }
};

// @desc    Upload a new landing page image (Admin)
// @route   POST /api/landing-images
// @access  Private (Admin)
exports.addLandingImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file to upload'
      });
    }

    const rawSection = String(req.body?.section || 'showcase').trim().toLowerCase();
    const section = ['hero', 'category', 'showcase'].includes(rawSection) ? rawSection : 'showcase';
    const enabled = req.body?.enabled !== 'false' && req.body?.enabled !== false;

    const newItem = await withLandingLock(async () => {
      const manifest = await loadOrMigrateLandingManifest();
      const id = `landing-${crypto.randomUUID().slice(0, 8)}`;
      const { storagePath, publicUrl } = await uploadToCollectionStorage(req.file, LANDING_PREFIX, `landing_${id}`);

      let slot = String(req.body?.slot || '').trim();
      if (!slot) {
        if (section === 'hero') {
          const heroNumbers = (manifest.items || [])
            .map(i => /^hero-(\d+)$/i.exec(i.slot || ''))
            .filter(Boolean)
            .map(m => Number(m[1]));
          const nextHeroNum = (heroNumbers.length ? Math.max(...heroNumbers) : 0) + 1;
          slot = `hero-${nextHeroNum}`;
        } else {
          slot = `landing-${id}`;
        }
      }

      const maxOrder = (manifest.items || []).reduce((max, i) => Math.max(max, Number(i.order) || 0), 0);
      const created = {
        id,
        slot,
        section,
        title: String(req.body?.title || 'Landing Artwork').trim(),
        caption: String(req.body?.caption || '').trim(),
        category: String(req.body?.category || 'Portraits').trim(),
        imageUrl: publicUrl,
        storagePath,
        enabled,
        order: maxOrder + 1,
        updatedAt: new Date().toISOString()
      };

      manifest.items = [...(manifest.items || []), created];
      manifest.updatedAt = new Date().toISOString();
      await writeJson(LANDING_MANIFEST_KEY, manifest);
      return created;
    });

    setNoStoreHeaders(res);
    res.status(201).json({
      success: true,
      message: 'Landing page image added successfully',
      item: newItem
    });
  } catch (error) {
    console.error('Add landing image error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error uploading landing page image'
    });
  }
};

// @desc    Update or replace a landing page image (Admin)
// @route   PUT /api/landing-images/:id
// @access  Private (Admin)
exports.updateLandingImage = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withLandingLock(async () => {
      const manifest = await loadOrMigrateLandingManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);
      if (index === -1) return { notFound: true };

      const current = manifest.items[index];
      let nextImageUrl = current.imageUrl;
      let nextStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);
      const oldStoragePath = nextStoragePath;

      if (req.file) {
        const uploaded = await uploadToCollectionStorage(req.file, LANDING_PREFIX, `landing_${itemId}`);
        nextImageUrl = uploaded.publicUrl;
        nextStoragePath = uploaded.storagePath;

        if (oldStoragePath && oldStoragePath !== nextStoragePath) {
          await removeStorageIfUnreferenced(oldStoragePath, USER_GALLERY_MANIFEST_KEY);
        }
      }

      const rawSection = req.body?.section !== undefined ? String(req.body.section).trim().toLowerCase() : current.section;
      const nextSection = ['hero', 'category', 'showcase'].includes(rawSection) ? rawSection : current.section;
      const nextEnabled = req.body?.enabled !== undefined
        ? (req.body.enabled !== 'false' && req.body.enabled !== false)
        : current.enabled !== false;

      const updatedItem = {
        ...current,
        section: nextSection,
        title: req.body?.title !== undefined ? String(req.body.title).trim() : current.title,
        caption: req.body?.caption !== undefined ? String(req.body.caption).trim() : current.caption,
        category: req.body?.category !== undefined ? String(req.body.category).trim() : current.category,
        enabled: nextEnabled,
        order: req.body?.order !== undefined && Number.isFinite(Number(req.body.order))
          ? Number(req.body.order)
          : current.order,
        imageUrl: nextImageUrl,
        storagePath: nextStoragePath,
        updatedAt: new Date().toISOString()
      };

      manifest.items[index] = updatedItem;
      manifest.updatedAt = new Date().toISOString();
      await writeJson(LANDING_MANIFEST_KEY, manifest);
      return { updatedItem };
    });

    if (result.notFound) {
      return res.status(404).json({
        success: false,
        message: 'Landing page image not found'
      });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: req.file ? 'Landing page image replaced successfully' : 'Landing page image updated successfully',
      item: result.updatedItem
    });
  } catch (error) {
    console.error('Update landing image error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error updating landing page image'
    });
  }
};

// @desc    Enable or disable a landing page image (Admin)
// @route   PATCH /api/landing-images/:id/toggle
// @access  Private (Admin)
exports.toggleLandingImage = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withLandingLock(async () => {
      const manifest = await loadOrMigrateLandingManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);
      if (index === -1) return { notFound: true };

      const current = manifest.items[index];
      const nextEnabled = typeof req.body?.enabled === 'boolean'
        ? req.body.enabled
        : !(current.enabled !== false);

      const updatedItem = {
        ...current,
        enabled: nextEnabled,
        updatedAt: new Date().toISOString()
      };
      manifest.items[index] = updatedItem;
      manifest.updatedAt = new Date().toISOString();
      await writeJson(LANDING_MANIFEST_KEY, manifest);
      return { updatedItem };
    });

    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'Landing page image not found' });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: result.updatedItem.enabled ? 'Landing image enabled' : 'Landing image disabled',
      item: result.updatedItem
    });
  } catch (error) {
    console.error('Toggle landing image error:', error);
    res.status(500).json({ success: false, message: 'Error updating landing image status' });
  }
};

// @desc    Delete a landing page image (Admin)
// @route   DELETE /api/landing-images/:id
// @access  Private (Admin)
exports.deleteLandingImage = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withLandingLock(async () => {
      const manifest = await loadOrMigrateLandingManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);
      if (index === -1) return { notFound: true };

      const current = manifest.items[index];
      const oldStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);
      if (oldStoragePath) {
        await removeStorageIfUnreferenced(oldStoragePath, USER_GALLERY_MANIFEST_KEY);
      }

      manifest.items.splice(index, 1);
      manifest.updatedAt = new Date().toISOString();
      await writeJson(LANDING_MANIFEST_KEY, manifest);
      return { deletedId: itemId };
    });

    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'Landing page image not found' });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'Landing page image deleted successfully',
      deletedId: result.deletedId
    });
  } catch (error) {
    console.error('Delete landing image error:', error);
    res.status(500).json({ success: false, message: 'Error deleting landing page image' });
  }
};

// @desc    Reorder landing page images (Admin)
// @route   PUT /api/landing-images/reorder
// @access  Private (Admin)
exports.reorderLandingImages = async (req, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(String) : [];
    const items = await withLandingLock(async () => {
      const manifest = await loadOrMigrateLandingManifest();
      const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      manifest.items = sortLandingItems(
        (manifest.items || []).map((item, idx) => ({
          ...item,
          order: orderMap.has(item.id) ? orderMap.get(item.id) : orderedIds.length + idx + 1
        }))
      );
      manifest.updatedAt = new Date().toISOString();
      await writeJson(LANDING_MANIFEST_KEY, manifest);
      return manifest.items;
    });

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'Landing page image order saved',
      items
    });
  } catch (error) {
    console.error('Reorder landing images error:', error);
    res.status(500).json({ success: false, message: 'Error reordering landing page images' });
  }
};
