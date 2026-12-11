const express = require('express');
const router = express.Router();
const landingImageController = require('../controllers/landingImageController');
const { protectAdmin } = require('../middleware/auth');
const { upload } = require('../config/multer');

const singleLandingImage = (req, res, next) => {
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

// Public read route (enabled images only)
router.get('/', landingImageController.getPublicLandingImages);

// Admin management routes (full list + CRUD + reorder + toggle)
router.get('/admin', protectAdmin, landingImageController.getAdminLandingImages);
router.post('/', protectAdmin, singleLandingImage, landingImageController.addLandingImage);
router.put('/reorder', protectAdmin, landingImageController.reorderLandingImages);
router.patch('/:id/toggle', protectAdmin, landingImageController.toggleLandingImage);
router.put('/:id', protectAdmin, singleLandingImage, landingImageController.updateLandingImage);
router.delete('/:id', protectAdmin, landingImageController.deleteLandingImage);

module.exports = router;
