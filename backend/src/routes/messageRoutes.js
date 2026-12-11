const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { protect } = require('../middleware/auth');
const { messageImageUpload } = require('../config/multer');

router.use(protect);

router.get('/', messageController.getInboxSummary);
router.post('/announcements/:id/dismiss', messageController.dismissAnnouncement);
router.get('/contacts', messageController.getContacts);
router.get('/conversations', messageController.getConversations);
router.get('/thread/:otherUserId', messageController.getThread);
router.post('/', messageImageUpload, messageController.sendMessage);

module.exports = router;
