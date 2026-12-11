const path = require('path');
const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson } = require('../utils/appStore');

const GALLERY_MANIFEST_KEY = 'gallery-manifest.json';
const GALLERY_BUCKET = 'gallery';

let manifestLock = Promise.resolve();
function withManifestLock(fn) {
  const next = manifestLock.then(fn, fn);
  manifestLock = next.catch(() => {});
  return next;
}

const DEFAULT_HERO_SLOTS = [
  {
    id: 'hero-1',
    slot: 'hero-1',
    section: 'hero',
    title: 'Featured Portrait I',
    caption: 'Hyper-realistic graphite portrait',
    imageUrl: '/assets/landing-portfolio-1.jpeg',
    defaultImageUrl: '/assets/landing-portfolio-1.jpeg',
    category: 'Portraits',
    order: 1
  },
  {
    id: 'hero-2',
    slot: 'hero-2',
    section: 'hero',
    title: 'Featured Portrait II',
    caption: 'Custom charcoal family piece',
    imageUrl: '/assets/landing-portfolio-2.png',
    defaultImageUrl: '/assets/landing-portfolio-2.png',
    category: 'Portraits',
    order: 2
  },
  {
    id: 'hero-3',
    slot: 'hero-3',
    section: 'hero',
    title: 'Featured Decor III',
    caption: 'Statement living space artwork',
    imageUrl: '/assets/landing-portfolio-3.jpg',
    defaultImageUrl: '/assets/landing-portfolio-3.jpg',
    category: 'Home decor',
    order: 3
  },
  {
    id: 'hero-4',
    slot: 'hero-4',
    section: 'hero',
    title: 'Featured Work IV',
    caption: 'Fine pencil editorial artwork',
    imageUrl: '/assets/landing-portfolio-4.png',
    defaultImageUrl: '/assets/landing-portfolio-4.png',
    category: 'Office art',
    order: 4
  }
];

const DEFAULT_CATEGORY_SLOTS = [
  {
    id: 'cat-portraits',
    slot: 'cat-portraits',
    section: 'category',
    title: 'Portraits',
    caption: 'Family, friends, and loved ones in fine detail.',
    imageUrl: '/assets/portrait-example.png',
    defaultImageUrl: '/assets/portrait-example.png',
    category: 'Portraits',
    order: 5
  },
  {
    id: 'cat-home-decor',
    slot: 'cat-home-decor',
    section: 'category',
    title: 'Home decor',
    caption: 'Statement pieces for living rooms and bedrooms.',
    imageUrl: '/assets/home-decor-example.jfif',
    defaultImageUrl: '/assets/home-decor-example.jfif',
    category: 'Home decor',
    order: 6
  },
  {
    id: 'cat-office-art',
    slot: 'cat-office-art',
    section: 'category',
    title: 'Office works',
    caption: 'Artwork for lobbies, meeting rooms, and workspaces.',
    imageUrl: '/assets/office-art-example.jfif',
    defaultImageUrl: '/assets/office-art-example.jfif',
    category: 'Office works',
    order: 7
  }
];

function sanitizeFilename(name) {
  const ext = path.extname(name || '').toLowerCase() || '.jpg';
  const base = path.basename(name || 'image', ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'image';
  return `${base}${ext}`;
}

function withCacheBuster(url, versionTs) {
  if (!url || !/^https?:\/\//i.test(url)) return url;
  const cleanUrl = url.split('?')[0];
  return `${cleanUrl}?v=${versionTs || Date.now()}`;
}

function extractStoragePathFromUrl(url, bucketName) {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
}

async function ensureGalleryBucket() {
  if (!isSupabaseConfigured) return;
  try {
    const { data: buckets } = await supabaseAdmin.storage.listBuckets();
    if (!Array.isArray(buckets) || !buckets.some(b => b.name === GALLERY_BUCKET)) {
      await supabaseAdmin.storage.createBucket(GALLERY_BUCKET, { public: true });
    }
  } catch (err) {
    console.warn('Gallery bucket check warning:', err.message);
  }
}

async function loadOrSeedManifest() {
  const existing = await readJson(GALLERY_MANIFEST_KEY, null);
  if (existing && Array.isArray(existing.items)) {
    existing.items = existing.items.map(item => {
      if (item.slot === 'cat-office-art' && item.title === 'Office art') {
        return { ...item, title: 'Office works', category: 'Office works' };
      }
      return item;
    });
    return existing;
  }

  const seededItems = [
    ...DEFAULT_HERO_SLOTS.map(s => ({ ...s, updatedAt: new Date().toISOString() })),
    ...DEFAULT_CATEGORY_SLOTS.map(s => ({ ...s, updatedAt: new Date().toISOString() }))
  ];

  // Also include any pre-existing uploaded images in the Supabase gallery bucket
  if (isSupabaseConfigured) {
    try {
      await ensureGalleryBucket();
      const { data: files } = await supabaseAdmin.storage.from(GALLERY_BUCKET).list('', { limit: 100 });
      let orderIdx = seededItems.length + 1;
      for (const file of (files || [])) {
        if (!file.name || file.name.startsWith('.')) continue;
        const { data: urlData } = supabaseAdmin.storage.from(GALLERY_BUCKET).getPublicUrl(file.name);
        if (urlData?.publicUrl) {
          seededItems.push({
            id: `gal-${crypto.createHash('md5').update(file.name).digest('hex').slice(0, 10)}`,
            slot: 'community',
            section: 'gallery',
            title: 'Gallery Artwork',
            caption: 'Curated Artreva piece',
            imageUrl: urlData.publicUrl,
            storagePath: file.name,
            category: 'Curated',
            order: orderIdx++,
            updatedAt: file.updated_at || file.created_at || new Date().toISOString()
          });
        }
      }
    } catch (err) {
      console.warn('Could not list existing gallery bucket files:', err.message);
    }
  }

  const manifest = { items: seededItems, updatedAt: new Date().toISOString() };
  await writeJson(GALLERY_MANIFEST_KEY, manifest);
  return manifest;
}

async function uploadToGalleryBucket(file, prefix = 'gallery') {
  const safeName = sanitizeFilename(file.originalname);
  const objectPath = `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeName}`;

  if (!isSupabaseConfigured) {
    const b64 = file.buffer.toString('base64');
    return {
      storagePath: objectPath,
      publicUrl: `data:${file.mimetype || 'image/jpeg'};base64,${b64}`
    };
  }

  await ensureGalleryBucket();
  const { error } = await supabaseAdmin.storage
    .from(GALLERY_BUCKET)
    .upload(objectPath, file.buffer, {
      contentType: file.mimetype || 'image/jpeg',
      upsert: false,
      cacheControl: '0'
    });

  if (error) {
    throw new Error(error.message || 'Failed to upload gallery image');
  }

  const { data: urlData } = supabaseAdmin.storage.from(GALLERY_BUCKET).getPublicUrl(objectPath);
  const versionedUrl = withCacheBuster(urlData.publicUrl, Date.now());
  return {
    storagePath: objectPath,
    publicUrl: versionedUrl
  };
}

// @desc    Get all site gallery items & landing slots
// @route   GET /api/gallery
// @access  Public
exports.getGallery = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    const manifest = await loadOrSeedManifest();
    const items = (manifest.items || []).slice().sort((a, b) => (a.order || 999) - (b.order || 999));

    res.status(200).json({
      success: true,
      items,
      updatedAt: manifest.updatedAt
    });
  } catch (error) {
    console.error('Get gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching gallery images'
    });
  }
};

// @desc    Add a new gallery image (Admin)
// @route   POST /api/gallery
// @access  Private (Admin)
exports.addGalleryItem = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please select an image file to upload'
      });
    }

    const newItem = await withManifestLock(async () => {
      const manifest = await loadOrSeedManifest();
      const { storagePath, publicUrl } = await uploadToGalleryBucket(req.file, 'gallery_admin');

      const created = {
        id: `gal-${crypto.randomUUID().slice(0, 8)}`,
        slot: 'community',
        section: 'gallery',
        title: (req.body.title || 'Gallery Artwork').trim(),
        caption: (req.body.caption || '').trim(),
        category: (req.body.category || 'Curated').trim(),
        imageUrl: publicUrl,
        storagePath,
        order: (manifest.items?.length || 0) + 1,
        updatedAt: new Date().toISOString()
      };

      manifest.items = [...(manifest.items || []), created];
      manifest.updatedAt = new Date().toISOString();
      await writeJson(GALLERY_MANIFEST_KEY, manifest);
      return created;
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(201).json({
      success: true,
      message: 'Gallery image added successfully',
      item: newItem
    });
  } catch (error) {
    console.error('Add gallery item error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error uploading gallery image'
    });
  }
};

// @desc    Update or replace a gallery image (Admin)
// @route   PUT /api/gallery/:id
// @access  Private (Admin)
exports.updateGalleryItem = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withManifestLock(async () => {
      const manifest = await loadOrSeedManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);

      if (index === -1) {
        return { notFound: true };
      }

      const current = manifest.items[index];
      let nextImageUrl = current.imageUrl;
      let nextStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);
      const oldStoragePath = nextStoragePath;

      if (req.file) {
        const uploaded = await uploadToGalleryBucket(req.file, `gallery_${itemId}`);
        nextImageUrl = uploaded.publicUrl;
        nextStoragePath = uploaded.storagePath;

        // Delete old custom file from storage so bucket stays clean and no stale cache remains
        if (isSupabaseConfigured && oldStoragePath && oldStoragePath !== nextStoragePath) {
          const { error: rmErr } = await supabaseAdmin.storage.from(GALLERY_BUCKET).remove([oldStoragePath]);
          if (rmErr) {
            console.warn('Gallery old storage cleanup warning:', rmErr.message);
          }
        }
      }

      const updatedItem = {
        ...current,
        title: req.body.title !== undefined ? String(req.body.title).trim() : current.title,
        caption: req.body.caption !== undefined ? String(req.body.caption).trim() : current.caption,
        category: req.body.category !== undefined ? String(req.body.category).trim() : current.category,
        imageUrl: nextImageUrl,
        storagePath: nextStoragePath,
        updatedAt: new Date().toISOString()
      };

      manifest.items[index] = updatedItem;
      manifest.updatedAt = new Date().toISOString();
      await writeJson(GALLERY_MANIFEST_KEY, manifest);
      return { updatedItem };
    });

    if (result.notFound) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({
      success: true,
      message: req.file ? 'Gallery image replaced successfully' : 'Gallery item updated successfully',
      item: result.updatedItem
    });
  } catch (error) {
    console.error('Update gallery item error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error updating gallery image'
    });
  }
};

// @desc    Delete gallery image or reset landing slot to default (Admin)
// @route   DELETE /api/gallery/:id
// @access  Private (Admin)
exports.deleteGalleryItem = async (req, res) => {
  try {
    const itemId = String(req.params.id || '').trim();
    const result = await withManifestLock(async () => {
      const manifest = await loadOrSeedManifest();
      const index = (manifest.items || []).findIndex(i => i.id === itemId);

      if (index === -1) {
        return { notFound: true };
      }

      const current = manifest.items[index];
      const oldStoragePath = current.storagePath || extractStoragePathFromUrl(current.imageUrl, GALLERY_BUCKET);

      if (isSupabaseConfigured && oldStoragePath) {
        const { error: rmErr } = await supabaseAdmin.storage.from(GALLERY_BUCKET).remove([oldStoragePath]);
        if (rmErr) {
          console.warn('Gallery storage delete warning:', rmErr.message);
        }
      }

      manifest.items.splice(index, 1);
      manifest.updatedAt = new Date().toISOString();
      await writeJson(GALLERY_MANIFEST_KEY, manifest);
      return { deleted: true, deletedId: itemId };
    });

    if (result.notFound) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({
      success: true,
      message: 'Gallery image deleted successfully',
      deletedId: result.deletedId
    });
  } catch (error) {
    console.error('Delete gallery item error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error removing gallery image'
    });
  }
};

exports.reorderGalleryImages = async (req, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(String) : [];
    const items = await withManifestLock(async () => {
      const manifest = await loadOrSeedManifest();
      const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      manifest.items = (manifest.items || []).map((item, idx) => ({
        ...item,
        order: orderMap.has(item.id) ? orderMap.get(item.id) : orderedIds.length + idx + 1
      }));
      manifest.updatedAt = new Date().toISOString();
      await writeJson(GALLERY_MANIFEST_KEY, manifest);
      return manifest.items;
    });
    res.status(200).json({ success: true, items });
  } catch (error) {
    console.error('Reorder gallery error:', error);
    res.status(500).json({ success: false, message: 'Error reordering gallery images' });
  }
};

exports.getGalleryImages = exports.getGallery;
exports.addGalleryImage = exports.addGalleryItem;
exports.updateGalleryImage = exports.updateGalleryItem;
exports.deleteGalleryImage = exports.deleteGalleryItem;
