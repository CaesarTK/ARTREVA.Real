const crypto = require('crypto');
const { writeJson } = require('../utils/appStore');
const {
  USER_GALLERY_MANIFEST_KEY,
  USER_GALLERY_CATEGORIES_KEY,
  LANDING_MANIFEST_KEY,
  GALLERY_BUCKET,
  USER_GALLERY_PREFIX,
  withUserGalleryLock,
  slugifyCategory,
  extractStoragePathFromUrl,
  uploadToCollectionStorage,
  removeStorageIfUnreferenced,
  loadOrMigrateUserGalleryManifest,
  loadOrSeedUserGalleryCategories
} = require('../utils/imageCollections');

function setNoStoreHeaders(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

function sortItems(items) {
  return (items || []).slice().sort((a, b) => (Number(a.order) || 9999) - (Number(b.order) || 9999));
}

function sortCategories(categories) {
  return (categories || []).slice().sort((a, b) => (Number(a.order) || 9999) - (Number(b.order) || 9999));
}

// @desc    Get enabled user gallery images & categories for customer/artist gallery views
// @route   GET /api/user-gallery (and /api/gallery compatibility alias)
// @access  Public
exports.getPublicUserGallery = async (req, res) => {
  try {
    setNoStoreHeaders(res);
    const [manifest, catData] = await Promise.all([
      loadOrMigrateUserGalleryManifest(),
      loadOrSeedUserGalleryCategories()
    ]);

    const categories = sortCategories(catData.categories).filter(c => c.enabled !== false);
    const disabledCategories = new Set(
      (catData.categories || []).filter(c => c.enabled === false).map(c => c.name.toLowerCase())
    );

    const requestedCategory = String(req.query?.category || '').trim().toLowerCase();
    let items = sortItems(manifest.items).filter(item => {
      if (item.enabled === false) return false;
      const catLower = String(item.category || '').trim().toLowerCase();
      if (catLower && disabledCategories.has(catLower)) return false;
      return true;
    });

    if (requestedCategory && requestedCategory !== 'all') {
      items = items.filter(item => {
        const cat = String(item.category || '').trim().toLowerCase();
        return cat === requestedCategory || slugifyCategory(cat) === requestedCategory;
      });
    }

    res.status(200).json({
      success: true,
      collection: 'user-gallery',
      items,
      categories,
      updatedAt: manifest.updatedAt
    });
  } catch (error) {
    console.error('Get public user gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching user gallery images'
    });
  }
};

// @desc    Get all user gallery images (including disabled) + all categories for Admin
// @route   GET /api/user-gallery/admin
// @access  Private (Admin)
exports.getAdminUserGallery = async (req, res) => {
  try {
    setNoStoreHeaders(res);
    const [manifest, catData] = await Promise.all([
      loadOrMigrateUserGalleryManifest(),
      loadOrSeedUserGalleryCategories()
    ]);

    res.status(200).json({
      success: true,
      collection: 'user-gallery',
      items: sortItems(manifest.items),
      categories: sortCategories(catData.categories),
      updatedAt: manifest.updatedAt
    });
  } catch (error) {
    console.error('Get admin user gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching user gallery management data'
    });
  }
};

// @desc    Upload a new user gallery image (Admin)
// @route   POST /api/user-gallery
// @access  Private (Admin)
exports.addUserGalleryItem = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file to upload'
      });
    }

    const enabled = req.body?.enabled !== 'false' && req.body?.enabled !== false;
    const categoryName = String(req.body?.category || 'Curated').trim() || 'Curated';

    const newItem = await withUserGalleryLock(async () => {
      const [manifest, catData] = await Promise.all([
        loadOrMigrateUserGalleryManifest(),
        loadOrSeedUserGalleryCategories()
      ]);

      // Ensure chosen category exists in categories manifest
      const slug = slugifyCategory(categoryName);
      if (!catData.categories.some(c => c.slug === slug || c.name.toLowerCase() === categoryName.toLowerCase())) {
        catData.categories.push({
          id: slug,
          name: categoryName,
          slug,
          enabled: true,
          order: catData.categories.length + 1
        });
        catData.updatedAt = new Date().toISOString();
        await writeJson(USER_GALLERY_CATEGORIES_KEY, catData);
      }

      const id = `ug-${crypto.randomUUID().slice(0, 8)}`;
      const { storagePath, publicUrl } = await uploadToCollectionStorage(req.file, USER_GALLERY_PREFIX, `ug_${id}`);
      const maxOrder = (manifest.items || []).reduce((max, i) => Math.max(max, Number(i.order) || 0), 0);

      const created = {
        id,
        slot: 'community',
        section: 'user-gallery',
        title: String(req.body?.title || 'Gallery Artwork').trim(),
        caption: String(req.body?.caption || '').trim(),
        category: categoryName,
        imageUrl: publicUrl,
        storagePath,
        enabled,
        order: maxOrder + 1,
        updatedAt: new Date().toISOString()
      };

      manifest.items = [...(manifest.items || []), created];
      manifest.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      return created;
    });

    setNoStoreHeaders(res);
    res.status(201).json({
      success: true,
      message: 'User gallery image added successfully',
      item: newItem
    });
  } catch (error) {
    console.error('Add user gallery item error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error uploading gallery image'
    });
  }
};

// @desc    Update or replace a user gallery image (Admin)
// @route   PUT /api/user-gallery/:id
// @access  Private (Admin)
exports.updateUserGalleryItem = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withUserGalleryLock(async () => {
      const manifest = await loadOrMigrateUserGalleryManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);
      if (index === -1) return { notFound: true };

      const current = manifest.items[index];
      let nextImageUrl = current.imageUrl;
      let nextStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);
      const oldStoragePath = nextStoragePath;

      if (req.file) {
        const uploaded = await uploadToCollectionStorage(req.file, USER_GALLERY_PREFIX, `ug_${itemId}`);
        nextImageUrl = uploaded.publicUrl;
        nextStoragePath = uploaded.storagePath;

        if (oldStoragePath && oldStoragePath !== nextStoragePath) {
          await removeStorageIfUnreferenced(oldStoragePath, LANDING_MANIFEST_KEY);
        }
      }

      const nextCategory = req.body?.category !== undefined
        ? (String(req.body.category).trim() || current.category)
        : current.category;
      const nextEnabled = req.body?.enabled !== undefined
        ? (req.body.enabled !== 'false' && req.body.enabled !== false)
        : current.enabled !== false;

      const updatedItem = {
        ...current,
        title: req.body?.title !== undefined ? String(req.body.title).trim() : current.title,
        caption: req.body?.caption !== undefined ? String(req.body.caption).trim() : current.caption,
        category: nextCategory,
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
      await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      return { updatedItem };
    });

    if (result.notFound) {
      return res.status(404).json({
        success: false,
        message: 'User gallery item not found'
      });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: req.file ? 'User gallery image replaced successfully' : 'User gallery item updated successfully',
      item: result.updatedItem
    });
  } catch (error) {
    console.error('Update user gallery item error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error updating user gallery image'
    });
  }
};

// @desc    Enable or disable a user gallery image (Admin)
// @route   PATCH /api/user-gallery/:id/toggle
// @access  Private (Admin)
exports.toggleUserGalleryItem = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withUserGalleryLock(async () => {
      const manifest = await loadOrMigrateUserGalleryManifest();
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
      await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      return { updatedItem };
    });

    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'User gallery item not found' });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: result.updatedItem.enabled ? 'Gallery image enabled' : 'Gallery image disabled',
      item: result.updatedItem
    });
  } catch (error) {
    console.error('Toggle user gallery item error:', error);
    res.status(500).json({ success: false, message: 'Error updating gallery image status' });
  }
};

// @desc    Delete a user gallery image (Admin)
// @route   DELETE /api/user-gallery/:id
// @access  Private (Admin)
exports.deleteUserGalleryItem = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withUserGalleryLock(async () => {
      const manifest = await loadOrMigrateUserGalleryManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);
      if (index === -1) return { notFound: true };

      const current = manifest.items[index];
      const oldStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);
      if (oldStoragePath) {
        await removeStorageIfUnreferenced(oldStoragePath, LANDING_MANIFEST_KEY);
      }

      manifest.items.splice(index, 1);
      manifest.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      return { deletedId: itemId };
    });

    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'User gallery item not found' });
    }

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'User gallery image deleted successfully',
      deletedId: result.deletedId
    });
  } catch (error) {
    console.error('Delete user gallery item error:', error);
    res.status(500).json({ success: false, message: 'Error deleting user gallery image' });
  }
};

// @desc    Reorder user gallery images (Admin)
// @route   PUT /api/user-gallery/reorder
// @access  Private (Admin)
exports.reorderUserGalleryItems = async (req, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(String) : [];
    const items = await withUserGalleryLock(async () => {
      const manifest = await loadOrMigrateUserGalleryManifest();
      const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      manifest.items = sortItems(
        (manifest.items || []).map((item, idx) => ({
          ...item,
          order: orderMap.has(item.id) ? orderMap.get(item.id) : orderedIds.length + idx + 1
        }))
      );
      manifest.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      return manifest.items;
    });

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'User gallery order saved',
      items
    });
  } catch (error) {
    console.error('Reorder user gallery error:', error);
    res.status(500).json({ success: false, message: 'Error reordering user gallery images' });
  }
};

// @desc    Get user gallery categories
// @route   GET /api/user-gallery/categories
// @access  Public / Admin
exports.getUserGalleryCategories = async (_req, res) => {
  try {
    setNoStoreHeaders(res);
    const catData = await loadOrSeedUserGalleryCategories();
    res.status(200).json({
      success: true,
      categories: sortCategories(catData.categories)
    });
  } catch (error) {
    console.error('Get user gallery categories error:', error);
    res.status(500).json({ success: false, message: 'Error loading gallery categories' });
  }
};

// @desc    Create a user gallery category (Admin)
// @route   POST /api/user-gallery/categories
// @access  Private (Admin)
exports.createUserGalleryCategory = async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }

    const result = await withUserGalleryLock(async () => {
      const catData = await loadOrSeedUserGalleryCategories();
      const slug = slugifyCategory(name);
      if (catData.categories.some(c => c.slug === slug || c.name.toLowerCase() === name.toLowerCase())) {
        return { duplicate: true };
      }

      const maxOrder = catData.categories.reduce((m, c) => Math.max(m, Number(c.order) || 0), 0);
      const created = {
        id: slug,
        name,
        slug,
        enabled: req.body?.enabled !== false,
        order: maxOrder + 1
      };
      catData.categories.push(created);
      catData.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_CATEGORIES_KEY, catData);
      return { created, categories: sortCategories(catData.categories) };
    });

    if (result.duplicate) {
      return res.status(400).json({ success: false, message: 'Category already exists' });
    }

    setNoStoreHeaders(res);
    res.status(201).json({
      success: true,
      message: 'Category created successfully',
      category: result.created,
      categories: result.categories
    });
  } catch (error) {
    console.error('Create gallery category error:', error);
    res.status(500).json({ success: false, message: 'Error creating category' });
  }
};

// @desc    Update or toggle a user gallery category (Admin)
// @route   PUT /api/user-gallery/categories/:id
// @access  Private (Admin)
exports.updateUserGalleryCategory = async (req, res) => {
  try {
    const catId = String(req.params.id || '').trim();
    const result = await withUserGalleryLock(async () => {
      const [catData, manifest] = await Promise.all([
        loadOrSeedUserGalleryCategories(),
        loadOrMigrateUserGalleryManifest()
      ]);
      const idx = catData.categories.findIndex(c => c.id === catId || c.slug === catId);
      if (idx === -1) return { notFound: true };

      const current = catData.categories[idx];
      const nextName = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
      if (!nextName) return { invalidName: true };
      const nextEnabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : current.enabled !== false;

      catData.categories[idx] = {
        ...current,
        name: nextName,
        enabled: nextEnabled
      };
      catData.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_CATEGORIES_KEY, catData);

      // Update items referencing the old category name if renamed
      if (nextName !== current.name) {
        let changed = false;
        manifest.items = (manifest.items || []).map(item => {
          if (String(item.category || '').trim().toLowerCase() === current.name.toLowerCase()) {
            changed = true;
            return { ...item, category: nextName, updatedAt: new Date().toISOString() };
          }
          return item;
        });
        if (changed) {
          manifest.updatedAt = new Date().toISOString();
          await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
        }
      }

      return { category: catData.categories[idx], categories: sortCategories(catData.categories) };
    });

    if (result.notFound) return res.status(404).json({ success: false, message: 'Category not found' });
    if (result.invalidName) return res.status(400).json({ success: false, message: 'Category name cannot be empty' });

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'Category updated successfully',
      category: result.category,
      categories: result.categories
    });
  } catch (error) {
    console.error('Update gallery category error:', error);
    res.status(500).json({ success: false, message: 'Error updating category' });
  }
};

// @desc    Delete a user gallery category (Admin)
// @route   DELETE /api/user-gallery/categories/:id
// @access  Private (Admin)
exports.deleteUserGalleryCategory = async (req, res) => {
  try {
    const catId = String(req.params.id || '').trim();
    const result = await withUserGalleryLock(async () => {
      const [catData, manifest] = await Promise.all([
        loadOrSeedUserGalleryCategories(),
        loadOrMigrateUserGalleryManifest()
      ]);
      const idx = catData.categories.findIndex(c => c.id === catId || c.slug === catId);
      if (idx === -1) return { notFound: true };

      const removed = catData.categories[idx];
      if (catData.categories.length <= 1) {
        return { lastCategory: true };
      }

      catData.categories.splice(idx, 1);
      catData.updatedAt = new Date().toISOString();
      await writeJson(USER_GALLERY_CATEGORIES_KEY, catData);

      const fallbackName = catData.categories[0]?.name || 'Curated';
      let reassigned = false;
      manifest.items = (manifest.items || []).map(item => {
        if (String(item.category || '').trim().toLowerCase() === removed.name.toLowerCase()) {
          reassigned = true;
          return { ...item, category: fallbackName, updatedAt: new Date().toISOString() };
        }
        return item;
      });
      if (reassigned) {
        manifest.updatedAt = new Date().toISOString();
        await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
      }

      return { deletedId: catId, categories: sortCategories(catData.categories) };
    });

    if (result.notFound) return res.status(404).json({ success: false, message: 'Category not found' });
    if (result.lastCategory) return res.status(400).json({ success: false, message: 'At least one gallery category must remain' });

    setNoStoreHeaders(res);
    res.status(200).json({
      success: true,
      message: 'Category deleted and artworks reassigned cleanly',
      categories: result.categories
    });
  } catch (error) {
    console.error('Delete gallery category error:', error);
    res.status(500).json({ success: false, message: 'Error deleting category' });
  }
};
