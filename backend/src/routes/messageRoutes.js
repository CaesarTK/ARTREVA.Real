const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { protect } = require('../middleware/auth');

router.use(protect);

router.get('/', messageController.getInboxSummary);
router.get('/contacts', messageController.getContacts);
router.get('/conversations', messageController.getConversations);
router.get('/thread/:otherUserId', messageController.getThread);
router.post('/', messageController.sendMessage);

module.exports = router;
