const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { upload } = require('../config/multer');

const singleAvatarUpload = (req, res, next) => {
  const handler = upload.single('avatar');
  handler(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Invalid avatar image'
      });
    }
    next();
  });
};

// Public routes
router.post('/signup', authController.signup);
router.post('/signin', authController.signin);
router.post('/verify-email', authController.verifyEmail);
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);

// Protected routes
router.use(protect);
router.get('/me', authController.getMe);
router.put('/profile', authController.updateProfile);
router.post('/avatar', singleAvatarUpload, authController.uploadAvatar);
router.post('/resend-verification', authController.resendVerification);

module.exports = router;
