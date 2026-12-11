const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { protect, restrictTo, protectAdmin } = require('../middleware/auth');

// Paystack server-to-server webhook (verified strictly via x-paystack-signature HMAC-SHA512)
router.post('/payments/webhook', financeController.handlePaystackWebhook);

// Authenticated customer & artist payment/wallet routes
router.get('/payments/provider-status', protect, financeController.getProviderStatus);
router.post('/payments/checkout', protect, financeController.initializePaystackCheckout);
router.get('/payments/verify/:reference', protect, financeController.verifyClientPayment);

// Artist Paystack Nigerian banks, account verification, transfer recipient & withdrawals
router.get('/wallet/me', protect, restrictTo('artist'), financeController.getMyWallet);
router.get('/wallet/banks', protect, restrictTo('artist'), financeController.getNigerianBanks);
router.post('/wallet/bank-account/resolve', protect, restrictTo('artist'), financeController.resolveArtistBankAccount);
router.post('/wallet/bank-account/verify', protect, restrictTo('artist'), financeController.resolveArtistBankAccount);
router.put('/wallet/bank-account', protect, restrictTo('artist'), financeController.saveArtistBankAccount);
router.post('/wallet/withdraw', protect, restrictTo('artist'), financeController.requestWithdrawal);
router.post('/wallet/withdrawals/:reference/verify', protect, restrictTo('artist'), financeController.verifyArtistWithdrawal);

// Admin financial dashboard, CSV export, withdrawals verification & dispute controls
router.get('/admin/finances/overview', protectAdmin, financeController.getAdminFinancialOverview);
router.get('/admin/finances/export', protectAdmin, financeController.exportAdminFinancialReport);
router.put('/admin/finances/commission', protectAdmin, financeController.updateCommissionRate);
router.post('/admin/finances/disputes/:id/resolve', protectAdmin, financeController.resolveDispute);
router.post('/admin/finances/settlements/:orderId/release', protectAdmin, financeController.adminReleaseOrderEarnings);
router.post('/admin/finances/escrow/:orderId/release-request', protectAdmin, financeController.adminReleaseOrderEarnings);
router.post('/admin/finances/withdrawals/:id/verify', protectAdmin, financeController.adminVerifyWithdrawal);
router.post('/admin/finances/withdrawals/:id/complete', protectAdmin, financeController.adminCompleteWithdrawal);
router.post('/admin/finances/withdrawals/:id/reject', protectAdmin, financeController.adminRejectWithdrawal);

module.exports = router;
