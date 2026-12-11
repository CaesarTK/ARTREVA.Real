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
router.get('/', galleryController.getGalleryImages);

// Admin management routes
router.post('/', protectAdmin, singleGalleryImage, galleryController.addGalleryImage);
router.put('/reorder', protectAdmin, galleryController.reorderGalleryImages);
router.put('/:id', protectAdmin, singleGalleryImage, galleryController.updateGalleryImage);
router.delete('/:id', protectAdmin, galleryController.deleteGalleryImage);

module.exports = router;
