const express = require('express');
const router = express.Router();
const subscriptionController = require('../controllers/subscriptionController');
const financeController = require('../controllers/financeController');
const { protect, restrictTo, protectAdmin } = require('../middleware/auth');

// Public plan catalog (Free, Reva Pro, Reva Premium)
router.get('/subscriptions/plans', subscriptionController.getPublicPlans);

// Paystack server-to-server webhook alias (strictly verified via x-paystack-signature HMAC-SHA512)
router.post('/subscriptions/webhook', financeController.handlePaystackWebhook);

// Authenticated approved artist subscription endpoints
router.get('/subscriptions/me', protect, restrictTo('artist'), subscriptionController.getMySubscription);
router.post('/subscriptions/acknowledge-trial-welcome', protect, restrictTo('artist'), subscriptionController.acknowledgeTrialWelcome);
router.post('/subscriptions/select-free', protect, restrictTo('artist'), subscriptionController.selectFreePlan);
router.post('/subscriptions/checkout', protect, restrictTo('artist'), subscriptionController.initializeSubscriptionCheckout);
router.get('/subscriptions/payments/verify/:reference', protect, restrictTo('artist'), subscriptionController.verifyMySubscriptionPayment);
router.post('/subscriptions/cancel', protect, restrictTo('artist'), subscriptionController.cancelMySubscription);
router.post('/subscriptions/reactivate', protect, restrictTo('artist'), subscriptionController.reactivateMySubscription);

// Admin Artist Plans Management endpoints
router.get('/admin/subscriptions/overview', protectAdmin, subscriptionController.getAdminSubscriptionOverview);
router.put('/admin/subscriptions/plans/:slug', protectAdmin, subscriptionController.adminUpdatePlan);
router.put('/admin/subscriptions/settings', protectAdmin, subscriptionController.adminUpdateSettings);
router.post('/admin/subscriptions/payments/:reference/verify', protectAdmin, subscriptionController.adminVerifySubscriptionPayment);
router.post('/admin/subscriptions/artists/:artistId/assign', protectAdmin, subscriptionController.adminAssignArtistPlan);

module.exports = router;
