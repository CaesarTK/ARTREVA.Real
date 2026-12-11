const express = require('express');
const router = express.Router();
const artistController = require('../controllers/artistController');
const { protect, restrictTo } = require('../middleware/auth');
const { portfolioUpload, upload } = require('../config/multer');

const singleAvatarUpload = (req, res, next) => {
  upload.single('avatar')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Invalid image' });
    }
    next();
  });
};

const singleWorkUpload = (req, res, next) => {
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'media', maxCount: 1 }
  ])(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Invalid artwork file' });
    }
    req.file = req.files?.file?.[0] || req.files?.media?.[0] || null;
    next();
  });
};

// Public routes
router.get('/', artistController.getAllArtists);
router.post('/apply', protect, portfolioUpload, artistController.applyAsArtist);

// Specific protected routes MUST come before '/:id'
router.get('/me', protect, artistController.getMyArtistProfile);
router.get('/studio/me', protect, restrictTo('artist'), artistController.getMyArtistStudio);
router.get('/application', protect, artistController.getApplicationStatus);
router.post('/accept-update', protect, artistController.acceptArtistUpgrade);
router.post('/reject-update', protect, artistController.rejectArtistUpgrade);
router.put('/profile', protect, restrictTo('artist'), artistController.updateProfile);
router.post('/avatar', protect, restrictTo('artist'), singleAvatarUpload, artistController.uploadArtistAvatar);
router.post('/works', protect, restrictTo('artist'), singleWorkUpload, artistController.uploadArtistWork);
router.delete('/works/:fileId', protect, restrictTo('artist'), artistController.deleteArtistWork);

// Public artist by ID
router.get('/:id', artistController.getArtistById);

module.exports = router;
