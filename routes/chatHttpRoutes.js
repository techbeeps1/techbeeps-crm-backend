const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddlerware');
const chatHttpController = require('../controllers/chatHttpController');
const notificationController = require('../controllers/notificationController');

router.get('/test', (req, res) => res.json('chat ok'));

router.use(authMiddleware);

router.get('/people', chatHttpController.getPeople);
router.post('/ping', chatHttpController.pingPresence);
router.get('/messages/:userId', chatHttpController.getMessages);
router.post('/messages', chatHttpController.sendMessage);
router.post('/manually_message', chatHttpController.sendMessage);
router.put('/messages/:messageId/markAsRead', chatHttpController.markAsRead);
router.get('/notifications', notificationController.getNotifications);

module.exports = router;
