const multer = require('multer');
const path = require('path');

// Use memory storage for Supabase upload
const storage = multer.memoryStorage();

function isAllowedImageFile(file) {
  if (!file) return false;
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.jfif'];
  const imageMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']);
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
  return imageExtensions.includes(ext) && imageMimes.has(mime);
}

// File filter
const fileFilter = (req, file, cb) => {
  const videoExtensions = ['.mp4', '.mov', '.avi', '.mkv'];
  const videoMimes = new Set(['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/x-matroska', 'video/avi']);

  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();

  const isAllowedImage = isAllowedImageFile(file);
  const isAllowedVideo = videoExtensions.includes(ext) && videoMimes.has(mime);

  if (
    file.fieldname === 'portfolioImages' ||
    file.fieldname === 'profileImage' ||
    file.fieldname === 'avatar' ||
    file.fieldname === 'image' ||
    file.fieldname === 'referencePhoto' ||
    file.fieldname === 'deliveryImage'
  ) {
    if (isAllowedImage) {
      return cb(null, true);
    }
    return cb(new Error('Only JPEG, PNG, GIF, or WEBP image files are allowed'), false);
  }

  if (file.fieldname === 'portfolioVideos') {
    if (isAllowedVideo) {
      return cb(null, true);
    }
    return cb(new Error('Only MP4, MOV, AVI, or MKV video files are allowed'), false);
  }

  if (file.fieldname === 'portfolioFiles' || file.fieldname === 'file' || file.fieldname === 'media') {
    if (isAllowedImage || isAllowedVideo) {
      return cb(null, true);
    }
    return cb(new Error('Only JPEG/PNG/GIF/WEBP images or MP4/MOV/AVI/MKV videos are allowed'), false);
  }

  return cb(new Error('Unsupported file upload field'), false);
};

// Multer configuration
const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB max
  }
});

// Custom middleware to handle file size limits per field
const portfolioUpload = (req, res, next) => {
  const uploadFields = upload.fields([
    { name: 'portfolioImages', maxCount: 10 },
    { name: 'portfolioVideos', maxCount: 5 },
    { name: 'portfolioFiles', maxCount: 15 },
    { name: 'profileImage', maxCount: 1 }
  ]);

  uploadFields(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'File too large. Images must be under 2MB and videos under 10MB.'
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message
      });
    }

    // Additional validation for image size (2MB) across portfolioImages and portfolioFiles
    const imageCandidates = [
      ...(req.files?.portfolioImages || []),
      ...((req.files?.portfolioFiles || []).filter(f => String(f.mimetype || '').startsWith('image/')))
    ];
    if (imageCandidates.some(file => file.size > 2 * 1024 * 1024)) {
      return res.status(400).json({
        success: false,
        message: 'Portfolio images must be under 2MB each.'
      });
    }

    next();
  });
};

const commissionUpload = (req, res, next) => {
  upload.single('referencePhoto')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Reference photo must be under 10MB.' : err.message
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Invalid reference photo'
      });
    }
    next();
  });
};

const deliveryImageUpload = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return next();
  }
  upload.single('deliveryImage')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Delivered item image must be under 10MB.' : err.message
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Only JPEG, PNG, GIF, or WEBP image files are allowed for delivered items'
      });
    }
    next();
  });
};

const messageImageUpload = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return next();
  }
  upload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Image attachment must be under 10MB.' : err.message
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Only JPEG, PNG, GIF, or WEBP image files are allowed'
      });
    }
    next();
  });
};

module.exports = {
  upload,
  portfolioUpload,
  commissionUpload,
  deliveryImageUpload,
  messageImageUpload,
  isAllowedImageFile
};
