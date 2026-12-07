const { supabaseAdmin } = require('../config/supabase');
const { saveUploadFile } = require('../utils/uploadHelper');

// @desc    Get all public landing gallery images
// @route   GET /api/gallery
// @access  Public
exports.getGalleryImages = async (req, res) => {
  try {
    const { data: images, error } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      images: images || []
    });
  } catch (error) {
    console.error('Get gallery error:', error);
    res.status(500).json({
      success: false,
      message: 'Error loading gallery images'
    });
  }
};

// @desc    Add a new gallery image (Admin)
// @route   POST /api/admin/gallery
// @access  Private (Admin)
exports.addGalleryImage = async (req, res) => {
  try {
    const title = (req.body.title || 'Featured Artwork').trim();
    let imageUrl = (req.body.imageUrl || '').trim();

    if (req.file) {
      const fileName = `gallery_${Date.now()}_${req.file.originalname}`;
      imageUrl = await saveUploadFile('gallery', fileName, req.file);
    }

    if (!imageUrl) {
      return res.status(400).json({
        success: false,
        message: 'Please upload an image file or provide an image URL'
      });
    }

    const { data: existing } = await supabaseAdmin
      .from('gallery_images')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);

    const nextOrder = (existing && existing[0] ? Number(existing[0].sort_order || 0) : 0) + 1;

    const { data: created, error } = await supabaseAdmin
      .from('gallery_images')
      .insert({
        title,
        image_url: imageUrl,
        sort_order: nextOrder
      })
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(201).json({
      success: true,
      message: 'Gallery image added',
      image: created
    });
  } catch (error) {
    console.error('Add gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error adding gallery image'
    });
  }
};

// @desc    Change / update a gallery image (Admin)
// @route   PUT /api/admin/gallery/:id
// @access  Private (Admin)
exports.updateGalleryImage = async (req, res) => {
  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('gallery_images')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !existing) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    const updates = {};
    if (req.body.title !== undefined) {
      updates.title = req.body.title.trim() || existing.title;
    }

    if (req.file) {
      const fileName = `gallery_${Date.now()}_${req.file.originalname}`;
      updates.image_url = await saveUploadFile('gallery', fileName, req.file);
    } else if (req.body.imageUrl && req.body.imageUrl.trim()) {
      updates.image_url = req.body.imageUrl.trim();
    }

    const { data: updated, error } = await supabaseAdmin
      .from('gallery_images')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    res.status(200).json({
      success: true,
      message: 'Gallery image updated',
      image: updated
    });
  } catch (error) {
    console.error('Update gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating gallery image'
    });
  }
};

// @desc    Remove a gallery image (Admin)
// @route   DELETE /api/admin/gallery/:id
// @access  Private (Admin)
exports.deleteGalleryImage = async (req, res) => {
  try {
    const { data: existing } = await supabaseAdmin
      .from('gallery_images')
      .select('id')
      .eq('id', req.params.id)
      .single();

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Gallery image not found'
      });
    }

    await supabaseAdmin
      .from('gallery_images')
      .delete()
      .eq('id', req.params.id);

    res.status(200).json({
      success: true,
      message: 'Gallery image removed'
    });
  } catch (error) {
    console.error('Delete gallery image error:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing gallery image'
    });
  }
};
