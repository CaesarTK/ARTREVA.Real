const fs = require('fs');
const path = require('path');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

async function trySupabaseUpload(bucket, safeName, file) {
  let { error } = await supabaseAdmin.storage
    .from(bucket)
    .upload(safeName, file.buffer, {
      contentType: file.mimetype || 'image/jpeg',
      upsert: false
    });

  if (error && /not found|bucket/i.test(error.message || '') && supabaseAdmin.storage.createBucket) {
    try {
      await supabaseAdmin.storage.createBucket(bucket, { public: true });
      const retry = await supabaseAdmin.storage
        .from(bucket)
        .upload(safeName, file.buffer, {
          contentType: file.mimetype || 'image/jpeg',
          upsert: false
        });
      error = retry.error;
    } catch (_bucketErr) {}
  }

  if (!error) {
    const { data: urlData } = supabaseAdmin.storage
      .from(bucket)
      .getPublicUrl(safeName);

    if (urlData?.publicUrl) {
      return urlData.publicUrl;
    }
  } else {
    console.warn('Supabase storage upload failed, falling back to local upload:', error.message);
  }
  return null;
}

async function saveUploadFile(bucket, fileName, file) {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (isSupabaseConfigured) {
    try {
      const publicUrl = await trySupabaseUpload(bucket, safeName, file);
      if (publicUrl) return publicUrl;
    } catch (err) {
      console.warn('Supabase storage error, falling back to local upload:', err.message);
    }
  }

  // Local disk fallback when Supabase storage bucket is unavailable or in local mode
  const uploadDir = path.join(__dirname, '../../uploads', bucket);
  await fs.promises.mkdir(uploadDir, { recursive: true });
  await fs.promises.writeFile(path.join(uploadDir, safeName), file.buffer);
  return `/uploads/${bucket}/${safeName}`;
}

module.exports = { saveUploadFile };
