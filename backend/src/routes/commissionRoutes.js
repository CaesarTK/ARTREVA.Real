const express = require('express');
const router = express.Router();
const commissionController = require('../controllers/commissionController');
const financeController = require('../controllers/financeController');
const { protect, restrictTo } = require('../middleware/auth');
const { commissionUpload, deliveryImageUpload } = require('../config/multer');

router.use(protect);

router.post('/', commissionUpload, commissionController.createCommission);
router.get('/my', commissionController.getMyCommissions);
router.get('/artist', restrictTo('artist'), commissionController.getArtistCommissions);
router.put('/:id/status', restrictTo('artist'), commissionController.updateCommissionStatus);
router.post('/:id/pay-part', commissionController.payPartPayment);

// Escrow & Quotation workflow routes
router.post('/:id/quote', restrictTo('artist'), financeController.sendQuotation);
router.post('/:id/accept-quote', financeController.acceptQuotation);
router.post('/:id/deliver', restrictTo('artist'), deliveryImageUpload, financeController.markOrderDelivered);
router.post('/:id/confirm-delivery', financeController.confirmDeliverySatisfaction);
router.post('/:id/dispute', financeController.openDispute);

module.exports = router;
