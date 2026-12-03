const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
  getVapidPublicKey,
  removeSubscription,
  saveSubscription,
} = require('../controllers/notificationController');

const router = express.Router();

router.get('/vapid-public-key', getVapidPublicKey);
router.post('/subscriptions', requireAuth, saveSubscription);
router.delete('/subscriptions', requireAuth, removeSubscription);

module.exports = router;
