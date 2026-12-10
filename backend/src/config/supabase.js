const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
const supabaseServiceKey = (
  process.env.SUPABASE_SERVICE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  supabaseAnonKey
).trim();

const isConfigured =
  /^https?:\/\/.+/.test(supabaseUrl) &&
  !supabaseUrl.includes('your_supabase') &&
  supabaseAnonKey.length > 0 &&
  !supabaseAnonKey.includes('your_supabase');

let supabase;
let supabaseAdmin;

if (isConfigured) {
  supabase = createClient(supabaseUrl.trim(), supabaseAnonKey.trim(), {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  supabaseAdmin = createClient(supabaseUrl.trim(), supabaseServiceKey.trim(), {
    auth: { persistSession: false, autoRefreshToken: false }
  });
} else {
  console.warn('[AI Studio] Supabase not configured — using persistent local store');

  const os = require('os');
  const resolveStoreDir = () => {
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
  };
  const STORE_DIR = resolveStoreDir();
  const STORE_FILE = path.join(STORE_DIR, 'artreva-store.json');

  const defaultGalleryImages = [
    {
      id: 'gallery-1',
      section: 'landing',
      title: 'Grace in Graphite',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-1.jpeg',
      sort_order: 1,
      created_at: new Date().toISOString()
    },
    {
      id: 'gallery-2',
      section: 'landing',
      title: 'Tethered Hands',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-2.png',
      sort_order: 2,
      created_at: new Date().toISOString()
    },
    {
      id: 'gallery-3',
      section: 'landing',
      title: 'Radiant Smile',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-3.jpg',
      sort_order: 3,
      created_at: new Date().toISOString()
    },
    {
      id: 'gallery-4',
      section: 'landing',
      title: 'Soulful Gaze',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-4.png',
      sort_order: 4,
      created_at: new Date().toISOString()
    },
    {
      id: 'user-gallery-1',
      section: 'user',
      title: 'Grace in Graphite',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-1.jpeg',
      sort_order: 1,
      created_at: new Date().toISOString()
    },
    {
      id: 'user-gallery-2',
      section: 'user',
      title: 'Tethered Hands',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-2.png',
      sort_order: 2,
      created_at: new Date().toISOString()
    },
    {
      id: 'user-gallery-3',
      section: 'user',
      title: 'Radiant Smile',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-3.jpg',
      sort_order: 3,
      created_at: new Date().toISOString()
    },
    {
      id: 'user-gallery-4',
      section: 'user',
      title: 'Soulful Gaze',
      category: 'Portraits',
      description: '',
      image_url: '/assets/landing-portfolio-4.png',
      sort_order: 4,
      created_at: new Date().toISOString()
    }
  ];

  // Persistent local JSON store for boot & preview without external Supabase
  const tables = {
    user_profiles: [],
    artists: [],
    portfolio_files: [],
    artworks: [],
    messages: [],
    admins: [],
    commissions: [],
    gallery_images: [...defaultGalleryImages]
  };

  const authUsers = new Map(); // email -> { user, password }
  const sessions = new Map(); // token -> user object
  const deletedUserIds = new Set(); // revoked/deleted user IDs
  const TOKEN_SECRET = process.env.MOCK_TOKEN_SECRET || process.env.JWT_SECRET || 'artreva-local-signing-secret-v1';

  const makeId = () => crypto.randomUUID();

  function signToken(user) {
    const payloadObj = {
      sub: user.id,
      email: user.email,
      fullName: user.user_metadata?.full_name || 'User',
      iat: Date.now()
    };
    const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payloadB64).digest('base64url');
    return `mock_jwt.${payloadB64}.${sig}`;
  }

  function verifySignedToken(token) {
    if (typeof token !== 'string' || !token.startsWith('mock_jwt.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, payloadB64, sig] = parts;
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payloadB64).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      return parsed && parsed.sub && parsed.email ? parsed : null;
    } catch (_err) {
      return null;
    }
  }

  function persistStore() {
    try {
      if (!fs.existsSync(STORE_DIR)) {
        fs.mkdirSync(STORE_DIR, { recursive: true });
      }
      const snapshot = {
        tables,
        authUsers: Array.from(authUsers.entries()),
        sessions: Array.from(sessions.entries()).map(([token, u]) => [token, u?.id]).filter(([, uid]) => Boolean(uid)),
        deletedUserIds: Array.from(deletedUserIds)
      };
      const tmpPath = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_FILE);
    } catch (err) {
      console.error('Failed to persist local store:', err.message);
    }
  }

  function loadStore() {
    try {
      if (!fs.existsSync(STORE_FILE)) return false;
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.tables && typeof parsed.tables === 'object') {
        for (const key of Object.keys(tables)) {
          if (Array.isArray(parsed.tables[key])) {
            tables[key] = parsed.tables[key];
          }
        }
        // Keep any custom/extra tables added dynamically
        for (const key of Object.keys(parsed.tables)) {
          if (!tables[key] && Array.isArray(parsed.tables[key])) {
            tables[key] = parsed.tables[key];
          }
        }
      }
      if (Array.isArray(parsed.authUsers)) {
        for (const [email, rec] of parsed.authUsers) {
          if (email && rec?.user) {
            authUsers.set(email, rec);
          }
        }
      }
      const usersById = new Map();
      for (const rec of authUsers.values()) {
        usersById.set(rec.user.id, rec.user);
      }
      if (Array.isArray(parsed.deletedUserIds)) {
        for (const uid of parsed.deletedUserIds) {
          if (uid) deletedUserIds.add(uid);
        }
      }
      if (Array.isArray(parsed.sessions)) {
        for (const [token, uid] of parsed.sessions) {
          const usr = usersById.get(uid);
          if (token && usr && !deletedUserIds.has(uid)) {
            sessions.set(token, usr);
          }
        }
      }
      if (Array.isArray(tables.gallery_images)) {
        const defaultTitleById = new Map(defaultGalleryImages.map(g => [g.id, g.title]));
        let galleryChanged = false;
        tables.gallery_images = tables.gallery_images.map(img => {
          const isOldDefaultTitle = /^Hyper-realistic Portrait/i.test(img.title || '');
          const nextTitle = isOldDefaultTitle && defaultTitleById.has(img.id)
            ? defaultTitleById.get(img.id)
            : img.title;
          const nextDesc = '';
          if (nextTitle !== img.title || (img.description || '') !== '') {
            galleryChanged = true;
          }
          return {
            ...img,
            title: nextTitle,
            description: nextDesc
          };
        });
        if (galleryChanged) {
          persistStore();
        }
      }
      return true;
    } catch (err) {
      console.error('Failed to load local store, starting fresh:', err.message);
      return false;
    }
  }

  loadStore();

  // Seed default mock admin only if no admins exist yet
  if (!tables.admins || tables.admins.length === 0) {
    const existingAdminAuth = authUsers.get('admin@artreva.com');
    const defaultAdminId = existingAdminAuth?.user?.id || makeId();
    const defaultAdminUser = existingAdminAuth?.user || {
      id: defaultAdminId,
      email: 'admin@artreva.com',
      email_confirmed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      user_metadata: { full_name: 'Artreva Admin' }
    };
    if (!existingAdminAuth) {
      authUsers.set('admin@artreva.com', {
        user: defaultAdminUser,
        password: process.env.MOCK_ADMIN_PASSWORD || 'Admin@123'
      });
    }
    tables.admins.push({
      id: defaultAdminId,
      full_name: 'Artreva Admin',
      email: 'admin@artreva.com',
      role: 'super-admin',
      permissions: [
        'manage-artists',
        'manage-commissions',
        'manage-users',
        'send-announcements',
        'send-notifications',
        'view-analytics',
        'manage-admins'
      ],
      is_active: true,
      last_login: null,
      created_at: defaultAdminUser.created_at
    });
    persistStore();
  } else if (!fs.existsSync(STORE_FILE)) {
    persistStore();
  }

  function createQueryBuilder(tableName) {
    let op = 'select';
    let payload = null;
    let filters = [];
    let orderSpec = null;
    let rangeSpec = null;
    let limitCount = null;
    let isSingle = false;
    let selectOpts = {};

    const execute = async () => {
      const store = tables[tableName] || (tables[tableName] = []);
      let rows = [...store];

      for (const f of filters) {
        if (f.type === 'eq') {
          rows = rows.filter(r => r[f.col] === f.val);
        } else if (f.type === 'in') {
          rows = rows.filter(r => Array.isArray(f.vals) && f.vals.includes(r[f.col]));
        }
      }

      if (op === 'upsert') {
        const conflictCol = upsertOpts?.onConflict || 'id';
        const items = Array.isArray(payload) ? payload : [payload];
        const results = [];
        for (const item of items) {
          const matchIdx = store.findIndex(r => r[conflictCol] !== undefined && r[conflictCol] === item[conflictCol]);
          if (matchIdx !== -1) {
            store[matchIdx] = { ...store[matchIdx], ...item, updated_at: new Date().toISOString() };
            results.push(store[matchIdx]);
          } else {
            const created = {
              id: item.id || makeId(),
              created_at: item.created_at || new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...item
            };
            store.push(created);
            results.push(created);
          }
        }
        persistStore();
        if (isSingle) {
          return { data: results[0] || null, error: null };
        }
        return { data: results, error: null };
      }

      if (op === 'insert') {
        const items = (Array.isArray(payload) ? payload : [payload]).map(item => ({
          id: item.id || makeId(),
          created_at: item.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...item
        }));
        store.push(...items);
        persistStore();
        if (isSingle) {
          return { data: items[0] || null, error: null };
        }
        return { data: items, error: null };
      }

      if (op === 'update') {
        const updated = [];
        for (let i = 0; i < store.length; i++) {
          const match = filters.every(f =>
            f.type === 'eq' ? store[i][f.col] === f.val :
            f.type === 'in' ? f.vals.includes(store[i][f.col]) : true
          );
          if (match) {
            store[i] = { ...store[i], ...payload, updated_at: new Date().toISOString() };
            updated.push(store[i]);
          }
        }
        if (updated.length > 0) persistStore();
        if (isSingle) {
          return { data: updated[0] || null, error: updated[0] ? null : { message: 'Not found' } };
        }
        return { data: updated, error: null };
      }

      if (op === 'delete') {
        const deleted = [];
        for (let i = store.length - 1; i >= 0; i--) {
          const match = filters.every(f =>
            f.type === 'eq' ? store[i][f.col] === f.val :
            f.type === 'in' ? f.vals.includes(store[i][f.col]) : true
          );
          if (match) {
            deleted.push(store.splice(i, 1)[0]);
          }
        }
        if (deleted.length > 0) persistStore();
        return { data: deleted, error: null };
      }

      if (orderSpec) {
        const { col, ascending } = orderSpec;
        rows.sort((a, b) => {
          if (a[col] === b[col]) return 0;
          return ascending ? (a[col] > b[col] ? 1 : -1) : (a[col] < b[col] ? 1 : -1);
        });
      }

      const totalCount = rows.length;

      if (rangeSpec) {
        rows = rows.slice(rangeSpec.from, rangeSpec.to + 1);
      } else if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }

      if (tableName === 'artists' && op === 'select' && !selectOpts.head) {
        rows = rows.map(artist => {
          const profile = (tables.user_profiles || []).find(u => u.id === artist.user_id);
          const files = (tables.portfolio_files || []).filter(f => f.artist_id === artist.id);
          const works = (tables.artworks || []).filter(w => w.artist_id === artist.id);
          return {
            ...artist,
            user_profiles: profile ? { full_name: profile.full_name, email: profile.email || '' } : null,
            portfolio_files: files,
            artworks: works
          };
        });
      }

      if (selectOpts.head) {
        return { data: null, count: totalCount, error: null };
      }

      if (isSingle) {
        if (rows.length === 0) {
          return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
        }
        return { data: rows[0], error: null };
      }

      return { data: rows, count: totalCount, error: null };
    };

    let upsertOpts = {};
    const builder = {
      select(_cols, opts = {}) {
        selectOpts = opts || {};
        return builder;
      },
      insert(data) {
        op = 'insert';
        payload = data;
        return builder;
      },
      upsert(data, opts = {}) {
        op = 'upsert';
        payload = data;
        upsertOpts = opts || {};
        return builder;
      },
      update(data) {
        op = 'update';
        payload = data;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col, val) {
        filters.push({ type: 'eq', col, val });
        return builder;
      },
      in(col, vals) {
        filters.push({ type: 'in', col, vals });
        return builder;
      },
      order(col, opts = { ascending: true }) {
        orderSpec = { col, ascending: opts.ascending !== false };
        return builder;
      },
      range(from, to) {
        rangeSpec = { from, to };
        return builder;
      },
      limit(n) {
        limitCount = n;
        return builder;
      },
      single() {
        isSingle = true;
        return builder;
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      }
    };

    return builder;
  }

  const mockAuth = {
    async signUp({ email, password, options }) {
      const normalized = (email || '').trim().toLowerCase();
      if (authUsers.has(normalized)) {
        return { data: { user: null, session: null }, error: { message: 'User already registered' } };
      }
      const id = makeId();
      const fullName = options?.data?.full_name || 'User';
      const user = {
        id,
        email: normalized,
        email_confirmed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        user_metadata: { full_name: fullName }
      };
      authUsers.set(normalized, { user, password });
      tables.user_profiles.push({
        id,
        full_name: fullName,
        email: normalized,
        role: 'client',
        created_at: user.created_at
      });
      const token = signToken(user);
      sessions.set(token, user);
      persistStore();
      return { data: { user, session: { access_token: token } }, error: null };
    },
    async signInWithPassword({ email, password }) {
      const normalized = (email || '').trim().toLowerCase();
      const record = authUsers.get(normalized);
      if (!record || record.password !== password) {
        return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      }
      const status = record.user.user_metadata?.account_status;
      if (status === 'suspended' || status === 'deactivated' || (record.user.banned_until && new Date(record.user.banned_until) > new Date())) {
        return {
          data: { user: null, session: null },
          error: { message: status === 'deactivated' ? 'Account is deactivated' : 'Account is suspended' }
        };
      }
      const token = signToken(record.user);
      sessions.set(token, record.user);
      persistStore();
      return { data: { user: record.user, session: { access_token: token } }, error: null };
    },
    async getUser(token) {
      const cleanToken = typeof token === 'string' ? token.trim() : '';
      if (!cleanToken || cleanToken === 'undefined' || cleanToken === 'null') {
        return { data: { user: null }, error: { message: 'Invalid token' } };
      }

      const cachedUser = sessions.get(cleanToken) || null;
      if (cachedUser) {
        if (deletedUserIds.has(cachedUser.id)) {
          sessions.delete(cleanToken);
          return { data: { user: null }, error: { message: 'Invalid token' } };
        }
        for (const rec of authUsers.values()) {
          if (rec.user.id === cachedUser.id) {
            return { data: { user: rec.user }, error: null };
          }
        }
      }

      const payload = verifySignedToken(cleanToken);
      if (payload && !deletedUserIds.has(payload.sub)) {
        for (const rec of authUsers.values()) {
          if (rec.user.id === payload.sub || rec.user.email === String(payload.email).toLowerCase()) {
            sessions.set(cleanToken, rec.user);
            return { data: { user: rec.user }, error: null };
          }
        }

        // Rehydrate session user if token was issued by another instance
        const normalizedEmail = String(payload.email).trim().toLowerCase();
        const restoredUser = {
          id: payload.sub,
          email: normalizedEmail,
          email_confirmed_at: new Date().toISOString(),
          created_at: new Date(payload.iat || Date.now()).toISOString(),
          user_metadata: { full_name: payload.fullName || 'User' }
        };
        sessions.set(cleanToken, restoredUser);
        return { data: { user: restoredUser }, error: null };
      }

      return { data: { user: null }, error: { message: 'Invalid token' } };
    },
    async verifyOtp() {
      return { data: {}, error: null };
    },
    async resend() {
      return { data: {}, error: null };
    },
    async resetPasswordForEmail() {
      return { data: {}, error: null };
    },
    async updateUser() {
      return { data: { session: null }, error: null };
    },
    async signOut() {
      return { error: null };
    },
    admin: {
      async createUser({ email, password, user_metadata }) {
        const normalized = (email || '').trim().toLowerCase();
        if (authUsers.has(normalized)) {
          return { data: { user: null }, error: { message: 'An account with this email already exists' } };
        }
        const id = makeId();
        const user = {
          id,
          email: normalized,
          email_confirmed_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          user_metadata: user_metadata || {}
        };
        authUsers.set(normalized, { user, password });
        persistStore();
        return { data: { user }, error: null };
      },
      async getUserById(userId) {
        for (const rec of authUsers.values()) {
          if (rec.user.id === userId) {
            return { data: { user: rec.user }, error: null };
          }
        }
        return { data: { user: null }, error: { message: 'User not found' } };
      },
      async updateUserById(userId, attrs = {}) {
        for (const rec of authUsers.values()) {
          if (rec.user.id === userId) {
            if (attrs.user_metadata) {
              rec.user.user_metadata = { ...(rec.user.user_metadata || {}), ...attrs.user_metadata };
            }
            if (attrs.ban_duration === 'none') {
              rec.user.banned_until = null;
            } else if (attrs.ban_duration) {
              rec.user.banned_until = new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString();
            }
            const nextStatus = attrs.user_metadata?.account_status;
            if (nextStatus) {
              tables.user_profiles = (tables.user_profiles || []).map(p =>
                p.id === userId ? { ...p, status: nextStatus } : p
              );
            }
            persistStore();
            return { data: { user: rec.user }, error: null };
          }
        }
        return { data: { user: null }, error: { message: 'User not found' } };
      },
      async deleteUser(userId) {
        if (userId) deletedUserIds.add(userId);
        for (const [email, rec] of authUsers.entries()) {
          if (rec.user.id === userId) {
            authUsers.delete(email);
          }
        }
        for (const [token, usr] of sessions.entries()) {
          if (usr.id === userId) {
            sessions.delete(token);
          }
        }
        const artistIds = new Set(
          (tables.artists || []).filter(a => a.user_id === userId).map(a => a.id)
        );
        tables.portfolio_files = (tables.portfolio_files || []).filter(f => !artistIds.has(f.artist_id));
        tables.artworks = (tables.artworks || []).filter(w => w.user_id !== userId && !artistIds.has(w.artist_id));
        tables.commissions = (tables.commissions || []).filter(c => c.client_id !== userId && !artistIds.has(c.artist_id));
        tables.messages = (tables.messages || []).filter(m => m.recipient_id !== userId && m.sender_id !== userId);
        tables.user_profiles = (tables.user_profiles || []).filter(p => p.id !== userId);
        tables.artists = (tables.artists || []).filter(a => a.user_id !== userId);
        persistStore();
        return { data: {}, error: null };
      },
      async listUsers() {
        return {
          data: { users: Array.from(authUsers.values()).map(r => r.user) },
          error: null
        };
      }
    }
  };

  const mockStorage = {
    async listBuckets() {
      return { data: [{ name: 'portfolios' }, { name: 'profiles' }, { name: 'works' }, { name: 'app-data' }], error: null };
    },
    async createBucket() {
      return { data: {}, error: null };
    },
    from(bucket) {
      return {
        async upload(fileName) {
          return { data: { path: `${bucket}/${fileName}` }, error: null };
        },
        async list() {
          return { data: [], error: null };
        },
        async remove() {
          return { data: [], error: null };
        },
        getPublicUrl(fileName) {
          return { data: { publicUrl: `/uploads/${bucket}/${fileName}` } };
        }
      };
    }
  };

  const mockClient = {
    auth: mockAuth,
    storage: mockStorage,
    from: (tableName) => createQueryBuilder(tableName)
  };

  supabase = mockClient;
  supabaseAdmin = mockClient;
}

module.exports = {
  supabase,
  supabaseAdmin,
  isSupabaseConfigured: isConfigured
};
