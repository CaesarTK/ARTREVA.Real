const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Ensure isolated local store & zero external Supabase calls during unit tests
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_ANON_KEY;
delete process.env.SUPABASE_SERVICE_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const BASE_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'artreva-img-sep-'));
process.env.ARTREVA_APP_STORE_DIR = BASE_TEST_DIR;

const { readJson, writeJson } = require('../src/utils/appStore');
const {
  LEGACY_GALLERY_MANIFEST_KEY,
  LANDING_MANIFEST_KEY,
  USER_GALLERY_MANIFEST_KEY,
  USER_GALLERY_CATEGORIES_KEY,
  LANDING_PREFIX,
  USER_GALLERY_PREFIX,
  extractStoragePathFromUrl,
  loadOrMigrateLandingManifest,
  loadOrMigrateUserGalleryManifest,
  loadOrSeedUserGalleryCategories
} = require('../src/utils/imageCollections');
const landingController = require('../src/controllers/landingImageController');
const userGalleryController = require('../src/controllers/userGalleryController');
const galleryController = require('../src/controllers/galleryController');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

function makeFakeImageFile(name = 'sample.png', content = 'png-bytes') {
  return {
    originalname: name,
    mimetype: 'image/png',
    buffer: Buffer.from(content, 'utf8')
  };
}

async function withFreshNamespace(fn) {
  const dir = fs.mkdtempSync(path.join(BASE_TEST_DIR, 'ns-'));
  const prev = process.env.ARTREVA_APP_STORE_DIR;
  process.env.ARTREVA_APP_STORE_DIR = dir;
  try {
    return await fn(dir);
  } finally {
    process.env.ARTREVA_APP_STORE_DIR = prev;
  }
}

test.after(() => {
  fs.rmSync(BASE_TEST_DIR, { recursive: true, force: true });
});

test('non-destructive migration separates legacy landing & user gallery records without deleting legacy manifest', async () => {
  await withFreshNamespace(async () => {
    const legacySeed = {
      items: [
        {
          id: 'hero-1',
          slot: 'hero-1',
          section: 'hero',
          title: 'Hero Portrait Legacy',
          imageUrl: '/assets/landing-portfolio-1.jpeg',
          category: 'Portraits',
          enabled: true,
          order: 1
        },
        {
          id: 'showcase-custom',
          slot: 'landing-custom',
          section: 'showcase',
          title: 'Landing Showcase Piece',
          imageUrl: '/uploads/showcase.png',
          category: 'Home decor',
          enabled: true,
          order: 2
        },
        {
          id: 'ug-legacy-1',
          slot: 'community',
          section: 'community',
          title: 'Customer Commission A',
          imageUrl: '/uploads/customer-a.png',
          category: 'Pet Portraits',
          enabled: true,
          order: 1
        }
      ],
      updatedAt: '2026-01-01T00:00:00.000Z'
    };

    await writeJson(LEGACY_GALLERY_MANIFEST_KEY, legacySeed);

    const landing = await loadOrMigrateLandingManifest();
    const userGallery = await loadOrMigrateUserGalleryManifest();
    const categories = await loadOrSeedUserGalleryCategories();
    const legacyAfter = await readJson(LEGACY_GALLERY_MANIFEST_KEY, null);

    assert.equal(landing.items.length, 2);
    assert.deepEqual(
      landing.items.map(i => i.id),
      ['hero-1', 'showcase-custom']
    );

    assert.equal(userGallery.items.length, 1);
    assert.equal(userGallery.items[0].id, 'ug-legacy-1');
    assert.equal(userGallery.items[0].section, 'user-gallery');

    assert.ok(
      categories.categories.some(c => c.name === 'Pet Portraits' && c.slug === 'pet-portraits'),
      'migration seeds custom categories from existing gallery records'
    );

    assert.deepEqual(legacyAfter, legacySeed, 'legacy gallery-manifest.json must remain intact');
  });
});

test('landing image CRUD, toggle, replace, and reorder never modify user gallery', async () => {
  await withFreshNamespace(async () => {
    await loadOrMigrateLandingManifest();
    await loadOrMigrateUserGalleryManifest();
    await loadOrSeedUserGalleryCategories();

    const userGalleryBefore = await readJson(USER_GALLERY_MANIFEST_KEY, null);
    const categoriesBefore = await readJson(USER_GALLERY_CATEGORIES_KEY, null);

    // Upload new landing image
    const uploadRes = createMockRes();
    await landingController.addLandingImage(
      {
        file: makeFakeImageFile('hero-new.png', 'hero-v1'),
        body: { section: 'hero', title: 'New Hero Piece', caption: 'Editorial graphite', category: 'Portraits' }
      },
      uploadRes
    );
    assert.equal(uploadRes.statusCode, 201);
    assert.equal(uploadRes.body.success, true);
    const createdId = uploadRes.body.item.id;
    assert.ok(uploadRes.body.item.storagePath.startsWith(`${LANDING_PREFIX}/`));

    // Replace image & update title
    const updateRes = createMockRes();
    await landingController.updateLandingImage(
      {
        params: { id: createdId },
        file: makeFakeImageFile('hero-v2.png', 'hero-v2'),
        body: { title: 'Updated Hero Piece' }
      },
      updateRes
    );
    assert.equal(updateRes.statusCode, 200);
    assert.equal(updateRes.body.item.title, 'Updated Hero Piece');

    // Toggle off -> omitted from public endpoint but kept in admin endpoint
    const toggleOffRes = createMockRes();
    await landingController.toggleLandingImage({ params: { id: createdId }, body: { enabled: false } }, toggleOffRes);
    assert.equal(toggleOffRes.statusCode, 200);
    assert.equal(toggleOffRes.body.item.enabled, false);

    const publicRes = createMockRes();
    await landingController.getPublicLandingImages({}, publicRes);
    assert.equal(publicRes.statusCode, 200);
    assert.equal(publicRes.body.collection, 'landing');
    assert.equal(publicRes.body.items.some(i => i.id === createdId), false);

    const adminRes = createMockRes();
    await landingController.getAdminLandingImages({}, adminRes);
    assert.equal(adminRes.body.items.some(i => i.id === createdId && i.enabled === false), true);

    // Reorder landing images
    const currentIds = adminRes.body.items.map(i => i.id);
    const reversed = currentIds.slice().reverse();
    const reorderRes = createMockRes();
    await landingController.reorderLandingImages({ body: { orderedIds: reversed } }, reorderRes);
    assert.equal(reorderRes.statusCode, 200);
    assert.deepEqual(reorderRes.body.items.map(i => i.id), reversed);

    // Delete landing image
    const deleteRes = createMockRes();
    await landingController.deleteLandingImage({ params: { id: createdId } }, deleteRes);
    assert.equal(deleteRes.statusCode, 200);
    assert.equal(deleteRes.body.deletedId, createdId);

    // User gallery & categories remain untouched
    const userGalleryAfter = await readJson(USER_GALLERY_MANIFEST_KEY, null);
    const categoriesAfter = await readJson(USER_GALLERY_CATEGORIES_KEY, null);
    assert.deepEqual(userGalleryAfter, userGalleryBefore);
    assert.deepEqual(categoriesAfter, categoriesBefore);
  });
});

test('user gallery CRUD, reorder, and category management stay isolated from landing page images', async () => {
  await withFreshNamespace(async () => {
    await loadOrMigrateLandingManifest();
    await loadOrMigrateUserGalleryManifest();
    await loadOrSeedUserGalleryCategories();

    const landingBefore = await readJson(LANDING_MANIFEST_KEY, null);

    // Create category
    const catCreateRes = createMockRes();
    await userGalleryController.createUserGalleryCategory({ body: { name: 'Archival Charcoal' } }, catCreateRes);
    assert.equal(catCreateRes.statusCode, 201);
    const catSlug = catCreateRes.body.category.slug;

    // Upload user gallery item in that category
    const uploadRes = createMockRes();
    await userGalleryController.addUserGalleryItem(
      {
        file: makeFakeImageFile('gallery-piece.png', 'ug-v1'),
        body: { title: 'Studio Study', caption: 'Charcoal on cotton', category: 'Archival Charcoal' }
      },
      uploadRes
    );
    assert.equal(uploadRes.statusCode, 201);
    const ugId = uploadRes.body.item.id;
    assert.ok(uploadRes.body.item.storagePath.startsWith(`${USER_GALLERY_PREFIX}/`));

    // Disable category -> public gallery hides its items without deleting them
    const catDisableRes = createMockRes();
    await userGalleryController.updateUserGalleryCategory(
      { params: { id: catSlug }, body: { enabled: false } },
      catDisableRes
    );
    assert.equal(catDisableRes.statusCode, 200);

    const hiddenPublicRes = createMockRes();
    await userGalleryController.getPublicUserGallery({ query: {} }, hiddenPublicRes);
    assert.equal(hiddenPublicRes.body.items.some(i => i.id === ugId), false);

    // Re-enable & rename category -> cascades rename to item
    const catRenameRes = createMockRes();
    await userGalleryController.updateUserGalleryCategory(
      { params: { id: catSlug }, body: { name: 'Master Charcoal', enabled: true } },
      catRenameRes
    );
    assert.equal(catRenameRes.statusCode, 200);

    const visiblePublicRes = createMockRes();
    await userGalleryController.getPublicUserGallery({ query: { category: 'master charcoal' } }, visiblePublicRes);
    assert.equal(visiblePublicRes.body.items.length, 1);
    assert.equal(visiblePublicRes.body.items[0].id, ugId);
    assert.equal(visiblePublicRes.body.items[0].category, 'Master Charcoal');

    // Delete category -> reassigns items cleanly to fallback active category
    const catDeleteRes = createMockRes();
    await userGalleryController.deleteUserGalleryCategory({ params: { id: catSlug } }, catDeleteRes);
    assert.equal(catDeleteRes.statusCode, 200);

    const adminUgAfterCatDelete = createMockRes();
    await userGalleryController.getAdminUserGallery({}, adminUgAfterCatDelete);
    const reassigned = adminUgAfterCatDelete.body.items.find(i => i.id === ugId);
    assert.ok(reassigned);
    assert.notEqual(reassigned.category, 'Master Charcoal');

    // Delete user gallery item
    const delItemRes = createMockRes();
    await userGalleryController.deleteUserGalleryItem({ params: { id: ugId } }, delItemRes);
    assert.equal(delItemRes.statusCode, 200);

    // Landing manifest stayed byte-for-byte untouched
    const landingAfter = await readJson(LANDING_MANIFEST_KEY, null);
    assert.deepEqual(landingAfter, landingBefore);
  });
});

test('legacy galleryController maps strictly to user gallery and never exposes landing images', async () => {
  await withFreshNamespace(async () => {
    await loadOrMigrateLandingManifest();
    await loadOrMigrateUserGalleryManifest();

    const uploadLandingRes = createMockRes();
    await landingController.addLandingImage(
      {
        file: makeFakeImageFile('landing-only.png', 'landing-only'),
        body: { section: 'hero', title: 'Strictly Landing Only' }
      },
      uploadLandingRes
    );
    assert.equal(uploadLandingRes.statusCode, 201);

    const legacyRes = createMockRes();
    await galleryController.getGallery({ query: {} }, legacyRes);
    assert.equal(legacyRes.statusCode, 200);
    assert.equal(legacyRes.body.collection, 'user-gallery');
    assert.equal(
      legacyRes.body.items.some(i => i.title === 'Strictly Landing Only'),
      false
    );
  });
});

test('extractStoragePathFromUrl parses public Supabase object paths cleanly', () => {
  const extracted = extractStoragePathFromUrl(
    'https://example.supabase.co/storage/v1/object/public/gallery/landing/hero_123.png?v=999',
    'gallery'
  );
  assert.equal(extracted, 'landing/hero_123.png');
  assert.equal(extractStoragePathFromUrl('/assets/landing-portfolio-1.jpeg', 'gallery'), null);
});
