const express = require('express');
const controller = require('./controller');
const { requireRole } = require('../../shared/auth');

const router = express.Router();

router.post('/validate', requireRole('cashier', 'admin'), controller.validateCode);
router.post('/redemptions', requireRole('cashier'), controller.redeemCode);
router.get('/redemptions', requireRole('cashier', 'admin', 'analyst'), controller.listRedemptions);
router.delete('/redemptions/:orderId', requireRole('cashier', 'admin'), controller.cancelRedemption);

module.exports = router;
