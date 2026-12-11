const path = require('path');
const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');
const { readJson, writeJson } = require('./appStore');

const LEGACY_GALLERY_MANIFEST_KEY = 'gallery-manifest.json';
const LANDING_MANIFEST_KEY = 'landing-images-manifest.json';
const USER_GALLERY_MANIFEST_KEY = 'user-gallery-manifest.json';
const USER_GALLERY_CATEGORIES_KEY = 'user-gallery-categories.json';
const GALLERY_BUCKET = 'gallery';
const LANDING_PREFIX = 'landing';
const USER_GALLERY_PREFIX = 'user-gallery';

let landingLock = Promise.resolve();
function withLandingLock(fn) {
  const next = landingLock.then(fn, fn);
  landingLock = next.catch(() => {});
  return next;
}

let userGalleryLock = Promise.resolve();
function withUserGalleryLock(fn) {
  const next = userGalleryLock.then(fn, fn);
  userGalleryLock = next.catch(() => {});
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
    enabled: true,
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
    enabled: true,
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
    enabled: true,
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
    category: 'Office works',
    enabled: true,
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
    imageUrl: '/assets/aistudio/99c6dd74-4626-40d1-bb30-51fac3e1d3e7-1_all_7971_1__4557eec0.jpg',
    defaultImageUrl: '/assets/aistudio/99c6dd74-4626-40d1-bb30-51fac3e1d3e7-1_all_7971_1__4557eec0.jpg',
    category: 'Portraits',
    enabled: true,
    order: 5
  },
  {
    id: 'cat-home-decor',
    slot: 'cat-home-decor',
    section: 'category',
    title: 'Home decor',
    caption: 'Statement pieces for living rooms and bedrooms.',
    imageUrl: '/assets/aistudio/home_decor_portfolio_image___landing_page_415cd078.jfif',
    defaultImageUrl: '/assets/aistudio/home_decor_portfolio_image___landing_page_415cd078.jfif',
    category: 'Home decor',
    enabled: true,
    order: 6
  },
  {
    id: 'cat-office-art',
    slot: 'cat-office-art',
    section: 'category',
    title: 'Office works',
    caption: 'Artwork for lobbies, meeting rooms, and workspaces.',
    imageUrl: '/assets/aistudio/office_portfolio_image__landing_page_ffb19533.jfif',
    defaultImageUrl: '/assets/aistudio/office_portfolio_image__landing_page_ffb19533.jfif',
    category: 'Office works',
    enabled: true,
    order: 7
  }
];

const DEFAULT_USER_GALLERY_SEEDS = [
  {
    id: 'ug-portrait-1',
    slot: 'community',
    section: 'user-gallery',
    title: 'Grace in Graphite',
    caption: 'Hand-drawn graphite portrait commission',
    imageUrl: '/assets/landing-portfolio-1.jpeg',
    defaultImageUrl: '/assets/landing-portfolio-1.jpeg',
    category: 'Portraits',
    enabled: true,
    order: 1
  },
  {
    id: 'ug-portrait-2',
    slot: 'community',
    section: 'user-gallery',
    title: 'Tethered Hands',
    caption: 'Custom charcoal portrait study',
    imageUrl: '/assets/landing-portfolio-2.png',
    defaultImageUrl: '/assets/landing-portfolio-2.png',
    category: 'Portraits',
    enabled: true,
    order: 2
  },
  {
    id: 'ug-decor-3',
    slot: 'community',
    section: 'user-gallery',
    title: 'Warm Living Space',
    caption: 'Framed hand-drawn decor statement',
    imageUrl: '/assets/landing-portfolio-3.jpg',
    defaultImageUrl: '/assets/landing-portfolio-3.jpg',
    category: 'Home decor',
    enabled: true,
    order: 3
  },
  {
    id: 'ug-office-4',
    slot: 'community',
    section: 'user-gallery',
    title: 'Soulful Gaze',
    caption: 'Editorial pencil study for studio walls',
    imageUrl: '/assets/landing-portfolio-4.png',
    defaultImageUrl: '/assets/landing-portfolio-4.png',
    category: 'Office works',
    enabled: true,
    order: 4
  }
];

const DEFAULT_USER_GALLERY_CATEGORIES = [
  { id: 'portraits', name: 'Portraits', slug: 'portraits', enabled: true, order: 1 },
  { id: 'home-decor', name: 'Home decor', slug: 'home-decor', enabled: true, order: 2 },
  { id: 'office-works', name: 'Office works', slug: 'office-works', enabled: true, order: 3 },
  { id: 'curated', name: 'Curated', slug: 'curated', enabled: true, order: 4 }
];

function sanitizeFilename(name) {
  const ext = path.extname(name || '').toLowerCase() || '.jpg';
  const base = path.basename(name || 'image', ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'image';
  return `${base}${ext}`;
}

function slugifyCategory(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `cat-${crypto.randomBytes(3).toString('hex')}`;
}

function withCacheBuster(url, versionTs) {
  if (!url || !/^https?:\/\//i.test(url)) return url;
  const cleanUrl = url.split('?')[0];
  return `${cleanUrl}?v=${versionTs || Date.now()}`;
}

function extractStoragePathFromUrl(url, bucketName = GALLERY_BUCKET) {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
}

function isLandingLegacyItem(item) {
  if (!item || typeof item !== 'object') return false;
  const sec = String(item.section || '').toLowerCase();
  const slot = String(item.slot || '').toLowerCase();
  return (
    sec === 'hero' ||
    sec === 'category' ||
    sec === 'landing' ||
    sec === 'showcase' ||
    slot.startsWith('hero-') ||
    slot.startsWith('cat-') ||
    slot.startsWith('landing-')
  );
}

function normalizeCollectionItem(item, fallbackSection, index = 0) {
  const next = {
    ...item,
    id: String(item.id || `${fallbackSection}-${crypto.randomUUID().slice(0, 8)}`),
    section: String(item.section || fallbackSection),
    title: String(item.title || 'Artwork').trim(),
    caption: String(item.caption || '').trim(),
    category: String(item.category || 'Curated').trim(),
    enabled: item.enabled !== false,
    order: Number.isFinite(Number(item.order)) ? Number(item.order) : index + 1,
    updatedAt: item.updatedAt || new Date().toISOString()
  };
  const legacyCategoryDefaultMap = {
    'cat-portraits': {
      oldUrl: '/assets/portrait-example.png',
      newUrl: '/assets/aistudio/99c6dd74-4626-40d1-bb30-51fac3e1d3e7-1_all_7971_1__4557eec0.jpg'
    },
    'cat-home-decor': {
      oldUrl: '/assets/home-decor-example.jfif',
      newUrl: '/assets/aistudio/home_decor_portfolio_image___landing_page_415cd078.jfif'
    },
    'cat-office-art': {
      oldUrl: '/assets/office-art-example.jfif',
      newUrl: '/assets/aistudio/office_portfolio_image__landing_page_ffb19533.jfif'
    }
  };
  const catUpgrade = legacyCategoryDefaultMap[next.slot];
  if (catUpgrade) {
    const cleanImg = String(next.imageUrl || '').trim();
    const cleanDef = String(next.defaultImageUrl || '').trim();
    if (!cleanImg || cleanImg === catUpgrade.oldUrl || `/${cleanImg}` === catUpgrade.oldUrl) {
      next.imageUrl = catUpgrade.newUrl;
    }
    if (!cleanDef || cleanDef === catUpgrade.oldUrl || `/${cleanDef}` === catUpgrade.oldUrl) {
      next.defaultImageUrl = catUpgrade.newUrl;
    }
  }
  if (next.slot === 'cat-office-art' && next.title === 'Office art') {
    next.title = 'Office works';
    next.category = 'Office works';
  }
  return next;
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

async function uploadToCollectionStorage(file, prefixFolder, fileTag) {
  const safeName = sanitizeFilename(file.originalname);
  const objectPath = `${prefixFolder}/${fileTag}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeName}`;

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
    throw new Error(error.message || 'Failed to upload image');
  }

  const { data: urlData } = supabaseAdmin.storage.from(GALLERY_BUCKET).getPublicUrl(objectPath);
  return {
    storagePath: objectPath,
    publicUrl: withCacheBuster(urlData.publicUrl, Date.now())
  };
}

async function removeStorageIfUnreferenced(storagePath, otherManifestKey) {
  if (!isSupabaseConfigured || !storagePath) return;
  try {
    const otherManifest = await readJson(otherManifestKey, { items: [] });
    const isShared = Array.isArray(otherManifest?.items) && otherManifest.items.some(item => {
      const p = item.storagePath || extractStoragePathFromUrl(item.imageUrl, GALLERY_BUCKET);
      return p && p === storagePath;
    });
    if (isShared) return;

    const { error } = await supabaseAdmin.storage.from(GALLERY_BUCKET).remove([storagePath]);
    if (error) {
      console.warn('Collection storage cleanup warning:', error.message);
    }
  } catch (err) {
    console.warn('Collection storage check warning:', err.message);
  }
}

async function loadOrMigrateLandingManifest() {
  const existing = await readJson(LANDING_MANIFEST_KEY, null);
  if (existing && Array.isArray(existing.items)) {
    return {
      items: existing.items.map((item, idx) => normalizeCollectionItem(item, 'showcase', idx)),
      updatedAt: existing.updatedAt || new Date().toISOString()
    };
  }

  const legacy = await readJson(LEGACY_GALLERY_MANIFEST_KEY, null);
  const nowIso = new Date().toISOString();
  let migratedItems = [];

  if (legacy && Array.isArray(legacy.items)) {
    migratedItems = legacy.items
      .filter(isLandingLegacyItem)
      .map((item, idx) => normalizeCollectionItem(item, item.section || 'showcase', idx));
  }

  if (migratedItems.length === 0) {
    migratedItems = [
      ...DEFAULT_HERO_SLOTS.map((s, idx) => normalizeCollectionItem({ ...s, updatedAt: nowIso }, 'hero', idx)),
      ...DEFAULT_CATEGORY_SLOTS.map((s, idx) => normalizeCollectionItem({ ...s, updatedAt: nowIso }, 'category', idx + 4))
    ];
  } else {
    const existingSlots = new Set(migratedItems.map(i => i.slot).filter(Boolean));
    DEFAULT_CATEGORY_SLOTS.forEach((slotSeed, idx) => {
      if (!existingSlots.has(slotSeed.slot)) {
        migratedItems.push(normalizeCollectionItem({ ...slotSeed, updatedAt: nowIso }, 'category', migratedItems.length + idx + 1));
      }
    });
  }

  const manifest = {
    collection: 'landing',
    items: migratedItems,
    migratedFromLegacyAt: nowIso,
    updatedAt: nowIso
  };
  await writeJson(LANDING_MANIFEST_KEY, manifest);
  return manifest;
}

async function loadOrMigrateUserGalleryManifest() {
  const existing = await readJson(USER_GALLERY_MANIFEST_KEY, null);
  if (existing && Array.isArray(existing.items)) {
    return {
      items: existing.items.map((item, idx) => normalizeCollectionItem(item, 'user-gallery', idx)),
      updatedAt: existing.updatedAt || new Date().toISOString()
    };
  }

  const nowIso = new Date().toISOString();
  const legacy = await readJson(LEGACY_GALLERY_MANIFEST_KEY, null);
  const landingManifest = await loadOrMigrateLandingManifest();
  const landingPaths = new Set(
    (landingManifest.items || [])
      .map(i => i.storagePath || extractStoragePathFromUrl(i.imageUrl, GALLERY_BUCKET))
      .filter(Boolean)
  );

  let migratedItems = [];
  if (legacy && Array.isArray(legacy.items)) {
    migratedItems = legacy.items
      .filter(item => !isLandingLegacyItem(item))
      .map((item, idx) => normalizeCollectionItem({
        ...item,
        section: 'user-gallery'
      }, 'user-gallery', idx));
  }

  // Also include any legacy uploaded gallery bucket files not claimed by landing
  if (isSupabaseConfigured) {
    try {
      await ensureGalleryBucket();
      const { data: files } = await supabaseAdmin.storage.from(GALLERY_BUCKET).list('', { limit: 100 });
      const seenPaths = new Set(
        migratedItems
          .map(i => i.storagePath || extractStoragePathFromUrl(i.imageUrl, GALLERY_BUCKET))
          .filter(Boolean)
      );
      let nextOrder = migratedItems.length + 1;
      for (const file of (files || [])) {
        if (!file.name || file.name.startsWith('.')) continue;
        if (landingPaths.has(file.name) || seenPaths.has(file.name)) continue;
        if (file.name === LANDING_PREFIX || file.name === USER_GALLERY_PREFIX) continue;
        const { data: urlData } = supabaseAdmin.storage.from(GALLERY_BUCKET).getPublicUrl(file.name);
        if (urlData?.publicUrl) {
          migratedItems.push(normalizeCollectionItem({
            id: `ug-${crypto.createHash('md5').update(file.name).digest('hex').slice(0, 10)}`,
            slot: 'community',
            section: 'user-gallery',
            title: 'Gallery Artwork',
            caption: 'Curated Artreva piece',
            imageUrl: urlData.publicUrl,
            storagePath: file.name,
            category: 'Curated',
            enabled: true,
            order: nextOrder++,
            updatedAt: file.updated_at || file.created_at || nowIso
          }, 'user-gallery', nextOrder));
        }
      }
    } catch (err) {
      console.warn('Could not scan existing gallery bucket files during user-gallery migration:', err.message);
    }
  }

  // If no custom gallery items existed yet, seed default independent user-gallery showcase items
  if (migratedItems.length === 0) {
    migratedItems = DEFAULT_USER_GALLERY_SEEDS.map((s, idx) =>
      normalizeCollectionItem({ ...s, updatedAt: nowIso }, 'user-gallery', idx)
    );
  }

  const manifest = {
    collection: 'user-gallery',
    items: migratedItems,
    migratedFromLegacyAt: nowIso,
    updatedAt: nowIso
  };
  await writeJson(USER_GALLERY_MANIFEST_KEY, manifest);
  return manifest;
}

async function loadOrSeedUserGalleryCategories() {
  const existing = await readJson(USER_GALLERY_CATEGORIES_KEY, null);
  if (existing && Array.isArray(existing.categories) && existing.categories.length > 0) {
    return existing;
  }

  const userGallery = await loadOrMigrateUserGalleryManifest();
  const catMap = new Map();
  DEFAULT_USER_GALLERY_CATEGORIES.forEach(c => {
    catMap.set(c.slug, { ...c });
  });

  (userGallery.items || []).forEach(item => {
    const rawName = String(item.category || '').trim();
    if (!rawName) return;
    const slug = slugifyCategory(rawName);
    if (!catMap.has(slug)) {
      catMap.set(slug, {
        id: slug,
        name: rawName,
        slug,
        enabled: true,
        order: catMap.size + 1
      });
    }
  });

  const payload = {
    categories: Array.from(catMap.values()).sort((a, b) => (a.order || 999) - (b.order || 999)),
    updatedAt: new Date().toISOString()
  };
  await writeJson(USER_GALLERY_CATEGORIES_KEY, payload);
  return payload;
}

module.exports = {
  LEGACY_GALLERY_MANIFEST_KEY,
  LANDING_MANIFEST_KEY,
  USER_GALLERY_MANIFEST_KEY,
  USER_GALLERY_CATEGORIES_KEY,
  GALLERY_BUCKET,
  LANDING_PREFIX,
  USER_GALLERY_PREFIX,
  withLandingLock,
  withUserGalleryLock,
  slugifyCategory,
  extractStoragePathFromUrl,
  uploadToCollectionStorage,
  removeStorageIfUnreferenced,
  loadOrMigrateLandingManifest,
  loadOrMigrateUserGalleryManifest,
  loadOrSeedUserGalleryCategories
};
