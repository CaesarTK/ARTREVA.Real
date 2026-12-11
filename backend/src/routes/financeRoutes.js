const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { protect, restrictTo, protectAdmin } = require('../middleware/auth');

// Payment provider webhook (verified strictly via HMAC signature)
router.post('/payments/webhook', financeController.handleEscrowWebhook);

// Authenticated customer & artist payment/wallet routes
router.get('/payments/provider-status', protect, financeController.getProviderStatus);
router.post('/payments/checkout', protect, financeController.initializeEscrowCheckout);

router.get('/wallet/me', protect, restrictTo('artist'), financeController.getMyWallet);
router.put('/wallet/bank-account', protect, restrictTo('artist'), financeController.updateBankAccount);
router.post('/wallet/bank-account/verify', protect, restrictTo('artist'), financeController.verifyBankAccount);
router.post('/wallet/withdraw', protect, restrictTo('artist'), financeController.requestWithdrawal);

// Admin financial dashboard & dispute controls
router.get('/admin/finances/overview', protectAdmin, financeController.getAdminFinancialOverview);
router.put('/admin/finances/commission', protectAdmin, financeController.updateCommissionRate);
router.post('/admin/finances/disputes/:id/resolve', protectAdmin, financeController.resolveDispute);
router.post('/admin/finances/escrow/:orderId/release-request', protectAdmin, financeController.adminInitiateEscrowRelease);

module.exports = router;
