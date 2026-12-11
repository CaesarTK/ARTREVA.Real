const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

const APP_DATA_BUCKET = 'app-data';
const memoryStore = new Map();
let bucketReady = false;

function getLocalStoreBaseDir() {
  const localDir = process.env.ARTREVA_APP_STORE_DIR
    ? path.resolve(process.env.ARTREVA_APP_STORE_DIR)
    : path.resolve(__dirname, '../../data/app-store');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    return localDir;
  } catch (_err) {
    const tmpDir = path.join(os.tmpdir(), 'artreva-app-store');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    return tmpDir;
  }
}

function sanitizeKey(key) {
  return String(key || '')
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9_.\-/]/g, '_');
}

function getSupabaseRestAuth() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, serviceKey };
}

async function ensureAppDataBucket() {
  if (!isSupabaseConfigured || bucketReady) return;
  try {
    const { data: buckets } = await supabaseAdmin.storage.listBuckets();
    const exists = Array.isArray(buckets) && buckets.some(b => b.name === APP_DATA_BUCKET);
    if (!exists) {
      await supabaseAdmin.storage.createBucket(APP_DATA_BUCKET, { public: false });
    }
    bucketReady = true;
  } catch (err) {
    console.warn('Unable to verify app-data bucket:', err.message);
  }
}

async function readJson(key, fallbackValue = null) {
  const safeKey = sanitizeKey(key);
  if (!isSupabaseConfigured) {
    const localDir = getLocalStoreBaseDir();
    const memKey = `${localDir}::${safeKey}`;
    if (memoryStore.has(memKey)) {
      return JSON.parse(JSON.stringify(memoryStore.get(memKey)));
    }
    try {
      const filePath = path.join(localDir, safeKey);
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        if (raw) {
          const parsed = JSON.parse(raw);
          memoryStore.set(memKey, parsed);
          return JSON.parse(JSON.stringify(parsed));
        }
      }
    } catch (_err) {}
    return fallbackValue;
  }

  try {
    await ensureAppDataBucket();
    const { url, serviceKey } = getSupabaseRestAuth();

    if (url && serviceKey) {
      const encodedPath = safeKey.split('/').map(encodeURIComponent).join('/');
      const cb = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const res = await fetch(
        `${url}/storage/v1/object/authenticated/${APP_DATA_BUCKET}/${encodedPath}?cb=${cb}`,
        {
          method: 'GET',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Cache-Control': 'no-cache, no-store',
            Pragma: 'no-cache'
          },
          cache: 'no-store'
        }
      );

      if (res.status === 404 || res.status === 400) {
        return fallbackValue;
      }

      if (res.ok) {
        const text = await res.text();
        if (!text) return fallbackValue;
        return JSON.parse(text);
      }
    }

    const { data, error } = await supabaseAdmin.storage
      .from(APP_DATA_BUCKET)
      .download(safeKey);

    if (error || !data) {
      return fallbackValue;
    }

    const text = await data.text();
    if (!text) return fallbackValue;
    return JSON.parse(text);
  } catch (_err) {
    return fallbackValue;
  }
}

async function writeJson(key, value) {
  const safeKey = sanitizeKey(key);
  if (!isSupabaseConfigured) {
    const localDir = getLocalStoreBaseDir();
    const memKey = `${localDir}::${safeKey}`;
    const cloned = JSON.parse(JSON.stringify(value));
    memoryStore.set(memKey, cloned);
    try {
      const filePath = path.join(localDir, safeKey);
      const parent = path.dirname(filePath);
      if (!fs.existsSync(parent)) {
        fs.mkdirSync(parent, { recursive: true });
      }
      fs.writeFileSync(filePath, JSON.stringify(cloned, null, 2), 'utf8');
    } catch (_err) {}
    return true;
  }

  await ensureAppDataBucket();
  const payload = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
  let { error } = await supabaseAdmin.storage
    .from(APP_DATA_BUCKET)
    .upload(safeKey, payload, {
      contentType: 'application/json',
      upsert: true,
      cacheControl: '0'
    });

  if (error && /not found|bucket/i.test(error.message || '')) {
    bucketReady = false;
    await ensureAppDataBucket();
    const retry = await supabaseAdmin.storage
      .from(APP_DATA_BUCKET)
      .upload(safeKey, payload, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0'
      });
    error = retry.error;
  }

  if (error) {
    throw new Error(error.message || 'Failed to persist store record');
  }
  return true;
}

module.exports = {
  readJson,
  writeJson,
  sanitizeKey
};
