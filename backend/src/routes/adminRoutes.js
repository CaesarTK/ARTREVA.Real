const express = require('express');
const router = express.Router();
const adminAuthController = require('../controllers/adminAuthController');
const adminController = require('../controllers/adminController');
const galleryController = require('../controllers/galleryController');
const { protectAdmin } = require('../middleware/auth');
const { galleryUpload } = require('../config/multer');

// Admin authentication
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

// Artist applications & account management
router.get('/artists/applications', adminController.getArtistApplications);
router.get('/artists/applications/:id', adminController.getArtistApplication);
router.put('/artists/applications/:id/approve', adminController.approveArtistApplication);
router.put('/artists/applications/:id/reject', adminController.rejectArtistApplication);
router.put('/artists/:id/status', adminController.updateArtistStatus);
router.delete('/artists/:id', adminController.deleteArtistAccount);

// User management
router.get('/users', adminController.getAllUsers);
router.put('/users/:id/status', adminController.updateUserStatus);
router.put('/users/:id/toggle-status', adminController.toggleUserStatus);
router.delete('/users/:id', adminController.deleteUser);

// Landing & User gallery management
router.get('/gallery', galleryController.getGalleryImages);
router.post('/gallery', galleryUpload, galleryController.addGalleryImage);
router.put('/gallery/reorder', galleryController.reorderGalleryImages);
router.put('/gallery/:id', galleryUpload, galleryController.updateGalleryImage);
router.delete('/gallery/:id', galleryController.deleteGalleryImage);

module.exports = router;
