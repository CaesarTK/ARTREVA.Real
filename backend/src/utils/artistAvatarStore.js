const fs = require('fs');
const path = require('path');

const AVATAR_STORE_PATH = path.join(__dirname, '../../data/artist-avatars.json');

function readAvatarStore() {
  try {
    if (!fs.existsSync(AVATAR_STORE_PATH)) return {};
    const raw = fs.readFileSync(AVATAR_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_e) {
    return {};
  }
}

function writeAvatarStore(data) {
  try {
    const dir = path.dirname(AVATAR_STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(AVATAR_STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch (_e) {}
}

async function setArtistAvatar(supabaseAdmin, artistId, userId, imageUrl) {
  if (!imageUrl) return;
  const store = readAvatarStore();
  if (artistId) store[artistId] = imageUrl;
  if (userId) store[userId] = imageUrl;
  writeAvatarStore(store);

  if (userId && supabaseAdmin?.auth?.admin?.updateUserById) {
    try {
      let existingMeta = {};
      if (supabaseAdmin.auth.admin.getUserById) {
        const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
        existingMeta = data?.user?.user_metadata || {};
      }
      await supabaseAdmin.auth.admin.updateUserById(userId, {
        user_metadata: {
          ...existingMeta,
          artist_profile_image: imageUrl
        }
      });
    } catch (_e) {}
  }
}

function resolveArtistAvatar(artist, authUser, storeCache) {
  if (!artist) return '';
  const store = storeCache || readAvatarStore();
  return (
    artist.profile_image_url ||
    artist.application_form?.profileImageUrl ||
    authUser?.user_metadata?.artist_profile_image ||
    (artist.id ? store[artist.id] : '') ||
    (artist.user_id ? store[artist.user_id] : '') ||
    ''
  );
}

module.exports = {
  readAvatarStore,
  setArtistAvatar,
  resolveArtistAvatar
};
