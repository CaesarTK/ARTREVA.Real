const express = require('express');
const router = express.Router();
const artistController = require('../controllers/artistController');
const { protect, restrictTo } = require('../middleware/auth');
const { portfolioUpload } = require('../config/multer');

// Public routes
router.get('/', artistController.getAllArtists);
router.get('/:id', artistController.getArtistById);

// Protected routes
router.use(protect);

// Artist application
router.post('/apply', portfolioUpload, artistController.applyAsArtist);
router.get('/application', artistController.getApplicationStatus);

// Artist profile (only for approved artists)
router.put('/profile', restrictTo('artist'), artistController.updateProfile);

module.exports = router;
