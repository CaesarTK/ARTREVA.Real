const fs = require('fs');
const path = require('path');
const { supabaseAdmin, isSupabaseConfigured } = require('../config/supabase');

async function saveUploadFile(bucket, fileName, file) {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (isSupabaseConfigured) {
    const { error } = await supabaseAdmin.storage
      .from(bucket)
      .upload(safeName, file.buffer, {
        contentType: file.mimetype,
        upsert: false
      });

    if (error) {
      throw error;
    }

    const { data: urlData } = supabaseAdmin.storage
      .from(bucket)
      .getPublicUrl(safeName);

    return urlData.publicUrl;
  }

  // Local disk fallback for in-memory mock / preview mode
  const uploadDir = path.join(__dirname, '../../uploads', bucket);
  await fs.promises.mkdir(uploadDir, { recursive: true });
  await fs.promises.writeFile(path.join(uploadDir, safeName), file.buffer);
  return `/uploads/${bucket}/${safeName}`;
}

module.exports = { saveUploadFile };
