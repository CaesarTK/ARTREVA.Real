const express = require('express');
const router = express.Router();
const artistController = require('../controllers/artistController');
const { protect, restrictTo } = require('../middleware/auth');
const { portfolioUpload } = require('../config/multer');

const { supabase } = require('../config/supabase');

const optionalProtect = async (req, res, next) => {
  try {
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      const token = req.headers.authorization.split(' ')[1];
      const { data: { user } } = await supabase.auth.getUser(token);
      if (user) req.user = user;
    }
  } catch (_err) {
    // Ignore invalid optional token for testing flow
  }
  next();
};

// Public routes
router.get('/', artistController.getAllArtists);
router.post('/apply', optionalProtect, portfolioUpload, artistController.applyAsArtist);
router.get('/:id', artistController.getArtistById);

// Protected routes
router.use(protect);

// Artist application status
router.get('/application', artistController.getApplicationStatus);

// Artist profile (only for approved artists)
router.put('/profile', restrictTo('artist'), artistController.updateProfile);

module.exports = router;
