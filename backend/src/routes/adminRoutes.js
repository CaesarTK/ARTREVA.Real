const express = require('express');
const router = express.Router();
const adminAuthController = require('../controllers/adminAuthController');
const adminController = require('../controllers/adminController');
const { protectAdmin } = require('../middleware/auth');

// Admin authentication
router.post('/auth/signin', adminAuthController.signin);

// Protected admin routes
router.use(protectAdmin);

// Admin profile
router.get('/auth/me', adminAuthController.getMe);

// Dashboard statistics
router.get('/stats', adminController.getDashboardStats);

// Artist applications management
router.get('/artists/applications', adminController.getArtistApplications);
router.get('/artists/applications/:id', adminController.getArtistApplication);
router.put('/artists/applications/:id/approve', adminController.approveArtistApplication);
router.put('/artists/applications/:id/reject', adminController.rejectArtistApplication);

// User management
router.get('/users', adminController.getAllUsers);
router.put('/users/:id/toggle-status', adminController.toggleUserStatus);

module.exports = router;
