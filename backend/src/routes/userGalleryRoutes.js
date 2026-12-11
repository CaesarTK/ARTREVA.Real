const express = require('express');
const router = express.Router();
const userGalleryController = require('../controllers/userGalleryController');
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

// Public read routes (enabled gallery items & categories)
router.get('/', userGalleryController.getPublicUserGallery);
router.get('/categories', userGalleryController.getUserGalleryCategories);

// Admin category management
router.post('/categories', protectAdmin, userGalleryController.createUserGalleryCategory);
router.put('/categories/:id', protectAdmin, userGalleryController.updateUserGalleryCategory);
router.delete('/categories/:id', protectAdmin, userGalleryController.deleteUserGalleryCategory);

// Admin user gallery item management
router.get('/admin', protectAdmin, userGalleryController.getAdminUserGallery);
router.post('/', protectAdmin, singleGalleryImage, userGalleryController.addUserGalleryItem);
router.put('/reorder', protectAdmin, userGalleryController.reorderUserGalleryItems);
router.patch('/:id/toggle', protectAdmin, userGalleryController.toggleUserGalleryItem);
router.put('/:id', protectAdmin, singleGalleryImage, userGalleryController.updateUserGalleryItem);
router.delete('/:id', protectAdmin, userGalleryController.deleteUserGalleryItem);

module.exports = router;
