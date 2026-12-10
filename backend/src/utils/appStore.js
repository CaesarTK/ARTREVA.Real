const crypto = require('crypto');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

const APP_DATA_BUCKET = 'app-data';
const memoryStore = new Map();
let bucketReady = false;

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
    if (!memoryStore.has(safeKey)) return fallbackValue;
    return JSON.parse(JSON.stringify(memoryStore.get(safeKey)));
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
    memoryStore.set(safeKey, JSON.parse(JSON.stringify(value)));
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
