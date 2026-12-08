const express = require('express');
const router = express.Router();
const artistController = require('../controllers/artistController');
const { protect, restrictTo } = require('../middleware/auth');
const { portfolioUpload, artworkUpload } = require('../config/multer');

// Public & specific routes
router.get('/', artistController.getAllArtists);

// Authenticated routes (must be declared before /:id)
router.post('/apply', protect, portfolioUpload, artistController.applyAsArtist);
router.post('/accept-update', protect, artistController.acceptArtistUpdate);
router.post('/reject-update', protect, artistController.rejectArtistUpdate);
router.get('/application', protect, artistController.getApplicationStatus);
router.get('/studio/me', protect, restrictTo('artist'), artistController.getMyArtistStudio);
router.put('/profile', protect, restrictTo('artist'), artistController.updateProfile);
router.post('/works', protect, restrictTo('artist'), artworkUpload, artistController.uploadArtwork);
router.delete('/works/:workId', protect, restrictTo('artist'), artistController.deleteArtwork);

// Public single artist route
router.get('/:id', artistController.getArtistById);

module.exports = router;
