const express = require('express');
const router = express.Router();
const commissionController = require('../controllers/commissionController');
const { protect, restrictTo } = require('../middleware/auth');
const { commissionUpload } = require('../config/multer');

router.use(protect);

router.post('/', commissionUpload, commissionController.createCommission);
router.get('/my', commissionController.getMyCommissions);
router.get('/artist', restrictTo('artist'), commissionController.getArtistCommissions);
router.put('/:id/status', restrictTo('artist'), commissionController.updateCommissionStatus);
router.post('/:id/pay-part', commissionController.payPartPayment);

module.exports = router;
