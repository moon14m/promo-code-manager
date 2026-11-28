
const express = require('express');
const controller = require('./controller');
const { requireRole } = require('../../shared/auth');

const router = express.Router();
const admin = requireRole('admin');
const adminOrAnalyst = requireRole('admin', 'analyst');

router.get('/campaigns', adminOrAnalyst, controller.listCampaigns);
router.post('/campaigns', admin, controller.createCampaign);
router.get('/campaigns/:id', adminOrAnalyst, controller.getCampaign);
router.put('/campaigns/:id', admin, controller.updateCampaign);
router.patch('/campaigns/:id/status', admin, controller.changeCampaignStatus);

router.get('/codes', adminOrAnalyst, controller.listCodes);
router.post('/codes', admin, controller.createCode);
router.post('/codes/bulk', admin, controller.createBulkCodes);
router.get('/codes/:code', adminOrAnalyst, controller.getCode);
router.patch('/codes/:code', admin, controller.updateCode);
router.delete('/codes/:code', admin, controller.deleteCode);

module.exports = router;
