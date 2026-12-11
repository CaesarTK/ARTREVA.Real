const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedImageFile } = require('../src/config/multer');

test('isAllowedImageFile accepts valid JPEG, PNG, GIF, and WEBP images', () => {
  assert.equal(isAllowedImageFile({ originalname: 'artwork.jpg', mimetype: 'image/jpeg' }), true);
  assert.equal(isAllowedImageFile({ originalname: 'portrait.PNG', mimetype: 'image/png' }), true);
  assert.equal(isAllowedImageFile({ originalname: 'sketch.webp', mimetype: 'image/webp' }), true);
  assert.equal(isAllowedImageFile({ originalname: 'preview.gif', mimetype: 'image/gif' }), true);
});

test('isAllowedImageFile rejects videos, PDFs, HTML, and mismatched extensions', () => {
  assert.equal(isAllowedImageFile({ originalname: 'clip.mp4', mimetype: 'video/mp4' }), false);
  assert.equal(isAllowedImageFile({ originalname: 'receipt.pdf', mimetype: 'application/pdf' }), false);
  assert.equal(isAllowedImageFile({ originalname: 'script.html', mimetype: 'text/html' }), false);
  assert.equal(isAllowedImageFile({ originalname: 'spoof.png', mimetype: 'text/plain' }), false);
  assert.equal(isAllowedImageFile({ originalname: 'spoof.exe', mimetype: 'image/png' }), false);
  assert.equal(isAllowedImageFile(null), false);
});
