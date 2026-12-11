const userGalleryController = require('./userGalleryController');

// Legacy compatibility wrapper: /api/gallery strictly maps to User Gallery ONLY
// and never reads, writes, or modifies Landing Page images.
exports.getGallery = userGalleryController.getPublicUserGallery;
exports.getGalleryImages = userGalleryController.getPublicUserGallery;
exports.addGalleryItem = userGalleryController.addUserGalleryItem;
exports.addGalleryImage = userGalleryController.addUserGalleryItem;
exports.updateGalleryItem = userGalleryController.updateUserGalleryItem;
exports.updateGalleryImage = userGalleryController.updateUserGalleryItem;
exports.deleteGalleryItem = userGalleryController.deleteUserGalleryItem;
exports.deleteGalleryImage = userGalleryController.deleteUserGalleryItem;
exports.reorderGalleryImages = userGalleryController.reorderUserGalleryItems;
