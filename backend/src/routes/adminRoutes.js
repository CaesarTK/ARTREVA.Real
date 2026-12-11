const express = require('express');
const router = express.Router();
const adminAuthController = require('../controllers/adminAuthController');
const adminController = require('../controllers/adminController');
const { protectAdmin } = require('../middleware/auth');
const { upload } = require('../config/multer');

const singlePortfolioFile = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Invalid image file' });
    }
    next();
  });
};

// Admin authentication & first-time setup
router.get('/auth/setup-status', adminAuthController.getSetupStatus);
router.post('/auth/setup', adminAuthController.setupInitialAdmin);
router.post('/auth/signin', adminAuthController.signin);

// Protected admin routes
router.use(protectAdmin);

// Admin profile & admin account management
router.get('/auth/me', adminAuthController.getMe);
router.get('/admins', adminAuthController.listAdmins);
router.post('/admins', adminAuthController.createAdmin);
router.post('/admins/replace', adminAuthController.replaceCurrentAdmin);
router.delete('/admins/:id', adminAuthController.deleteAdmin);

// Dashboard statistics
router.get('/stats', adminController.getDashboardStats);

// Artist applications & portfolio management
router.get('/artists/applications', adminController.getArtistApplications);
router.get('/artists/applications/:id', adminController.getArtistApplication);
router.put('/artists/applications/:id/approve', adminController.approveArtistApplication);
router.put('/artists/applications/:id/reject', adminController.rejectArtistApplication);
router.post('/artists/:id/portfolio', singlePortfolioFile, adminController.addArtistPortfolioFile);
router.put('/artists/:id/portfolio/:fileId', singlePortfolioFile, adminController.replaceArtistPortfolioFile);
router.delete('/artists/:id/portfolio/:fileId', adminController.deleteArtistPortfolioFile);

// User management
router.get('/users', adminController.getAllUsers);
router.put('/users/:id/status', adminController.updateUserStatus);
router.put('/users/:id/toggle-status', adminController.toggleUserStatus);
router.delete('/users/:id', adminController.deleteUser);

// Admin direct messaging to artists
router.get('/messages/artists', adminController.getArtistsForMessaging);
router.get('/messages/conversations', adminController.getAdminConversations);
router.get('/messages/thread/:artistUserId', adminController.getAdminThread);
router.post('/messages', adminController.sendAdminMessage);

// Admin targeted announcements (artists-only vs general/all vs clients)
router.get('/announcements', adminController.getAnnouncements);
router.post('/announcements', adminController.createAnnouncement);
router.delete('/announcements/:id', adminController.deleteAnnouncement);

module.exports = router;
