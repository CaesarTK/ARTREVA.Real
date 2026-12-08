const multer = require('multer');
const path = require('path');

// Use memory storage for Supabase upload
const storage = multer.memoryStorage();

// File filter
const fileFilter = (req, file, cb) => {
  // Allowed image extensions
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.jfif', '.avif', '.bmp'];
  // Allowed video extensions
  const videoExtensions = ['.mp4', '.mov', '.avi', '.mkv'];

  const ext = path.extname(file.originalname || '').toLowerCase();
  const isImageMime = Boolean(file.mimetype && file.mimetype.toLowerCase().startsWith('image/'));

  if (file.fieldname === 'portfolioImages' || file.fieldname === 'profileImage' || file.fieldname === 'image') {
    if (imageExtensions.includes(ext) || isImageMime) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (JPG, PNG, WEBP, GIF) are allowed'), false);
    }
  } else if (file.fieldname === 'portfolioVideos') {
    if (videoExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only video files are allowed for videos'), false);
    }
  } else {
    cb(null, true);
  }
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
    { name: 'portfolioFiles', maxCount: 15 }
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

    // Additional validation for image size (2MB)
    if (req.files && req.files.portfolioImages) {
      const oversizedImages = req.files.portfolioImages.filter(file => file.size > 2 * 1024 * 1024);
      if (oversizedImages.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Portfolio images must be under 2MB each.'
        });
      }
    }

    next();
  });
};

const artworkUpload = (req, res, next) => {
  upload.single('media')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 10MB).' : err.message
      });
    } else if (err) {
      return res.status(400).json({ success: false, message: err.message });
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
      return res.status(400).json({ success: false, message: err.message });
    }
    next();
  });
};

const galleryUpload = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Image must be under 10MB.' : err.message
      });
    } else if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next();
  });
};

module.exports = {
  upload,
  portfolioUpload,
  artworkUpload,
  commissionUpload,
  galleryUpload
};
