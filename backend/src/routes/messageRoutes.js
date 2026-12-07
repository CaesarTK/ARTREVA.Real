const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const { protect } = require('../middleware/auth');

router.use(protect);

router.get('/', messageController.getMyMessages);
router.post('/', messageController.sendMessage);
router.put('/:id/read', messageController.markMessageRead);

module.exports = router;
