const express = require('express');
const controller = require('./controller');
const { ROLES, requireRole } = require('../../shared/auth');

const router = express.Router();
const anyRole = requireRole(...ROLES);
const admin = requireRole('admin');

router.post('/login', controller.login);
router.post('/logout', anyRole, controller.logout);
router.get('/me', anyRole, controller.me);
router.get('/users', admin, controller.listUsers);
router.post('/users', admin, controller.createUser);

module.exports = router;
