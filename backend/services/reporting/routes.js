// Reporting Service routes. Mounted at /api by app.js.
const express = require('express');
const controller = require('./controller');
const { requireRole } = require('../../shared/auth');

const router = express.Router();
const staff = requireRole('analyst', 'admin');

router.get('/reports/budgets', staff, controller.getBudgets);
router.get('/reports/rejections', staff, controller.getRejections);

router.post('/alerts/refresh', staff, controller.refreshAlerts);
router.get('/alerts', staff, controller.listAlerts);
router.patch('/alerts/:id', staff, controller.acknowledgeAlert);

router.get('/reports/exports', staff, controller.listExports);
router.post('/reports/exports', staff, controller.createExport);
router.get('/reports/exports/:id/download', staff, controller.downloadExport);
router.delete('/reports/exports/:id', requireRole('admin'), controller.deleteExport);

module.exports = router;
