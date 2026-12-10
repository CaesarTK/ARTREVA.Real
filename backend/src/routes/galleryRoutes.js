const express = require('express');
const router = express.Router();
const galleryController = require('../controllers/galleryController');
const { protectAdmin } = require('../middleware/auth');
const { upload } = require('../config/multer');

const singleGalleryImage = (req, res, next) => {
  const handler = upload.single('image');
  handler(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Invalid image upload'
      });
    }
    next();
  });
};

// Public read route
router.get('/', galleryController.getGallery);

// Admin management routes
router.post('/', protectAdmin, singleGalleryImage, galleryController.addGalleryItem);
router.put('/:id', protectAdmin, singleGalleryImage, galleryController.updateGalleryItem);
router.delete('/:id', protectAdmin, galleryController.deleteGalleryItem);

module.exports = router;
