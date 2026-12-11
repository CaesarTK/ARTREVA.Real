const express = require('express');
const router = express.Router();
const safetyController = require('../controllers/safetyController');
const { protect, protectAdmin } = require('../middleware/auth');

// Public policy terms & version
router.get('/safety/policy', safetyController.getPolicy);

// User acknowledgement & reporting
router.get('/safety/status', protect, safetyController.getStatus);
router.post('/safety/acknowledge', protect, safetyController.acknowledgePolicy);
router.post('/safety/reports', protect, safetyController.createReport);
router.get('/safety/reports/my', protect, safetyController.getMyReports);

// Admin safety review & enforcement
router.get('/admin/safety/reports', protectAdmin, safetyController.adminGetSafetyReports);
router.put('/admin/safety/reports/:id', protectAdmin, safetyController.adminReviewSafetyReport);

module.exports = router;
