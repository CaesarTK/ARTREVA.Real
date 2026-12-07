// Admin Gallery & Image Editor JavaScript
const API_URL = '/api';

let landingImages = [];
let userImages = [];
const pendingDeleteIds = new Set();

const editorState = {
    id: null,
    originalUrl: '',
    imgEl: null,
    rotation: 0,
    flipH: false,
    flipV: false,
    aspect: 'original',
    zoom: 100,
    panX: 0,
    panY: 0,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hasVisualChange: false,
    replacedFile: null,
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0
};

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = localStorage.getItem('adminToken');
    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        window.location.href = 'admin-signin.html';
        return;
    }

    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }

    setupUploadPreview('landing-new-file', 'landing-upload-preview', 'landing-upload-preview-img', 'landing-upload-preview-name');
    setupUploadPreview('user-new-file', 'user-upload-preview', 'user-upload-preview-img', 'user-upload-preview-name');

    const landingForm = document.getElementById('add-landing-form');
    if (landingForm) {
        landingForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = document.getElementById('landing-new-title').value.trim();
            const fileInput = document.getElementById('landing-new-file');
            if (!fileInput.files[0]) {
                showGalleryFeedback('Please select an image file to upload.', 'error');
                return;
            }
            const formData = new FormData();
            formData.append('section', 'landing');
            formData.append('title', title);
            formData.append('image', fileInput.files[0]);

            const ok = await submitNewGalleryImage(formData);
            if (ok) {
                landingForm.reset();
                resetUploadPreview('landing-upload-preview', 'landing-upload-preview-img');
            }
        });
    }

    const userForm = document.getElementById('add-user-form');
    if (userForm) {
        userForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = document.getElementById('user-new-title').value.trim();
            const category = document.getElementById('user-new-category').value;
            const description = document.getElementById('user-new-desc').value.trim();
            const fileInput = document.getElementById('user-new-file');
            if (!fileInput.files[0]) {
                showGalleryFeedback('Please select an image file to upload.', 'error');
                return;
            }
            const formData = new FormData();
            formData.append('section', 'user');
            formData.append('title', title);
            formData.append('category', category);
            formData.append('description', description);
            formData.append('image', fileInput.files[0]);

            const ok = await submitNewGalleryImage(formData);
            if (ok) {
                userForm.reset();
                resetUploadPreview('user-upload-preview', 'user-upload-preview-img');
            }
        });
    }

    // Editor file replacement & canvas drag
    const editorReplaceInput = document.getElementById('editorReplaceFile');
    if (editorReplaceInput) {
        editorReplaceInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            editorState.replacedFile = file;
            editorState.hasVisualChange = true;
            const reader = new FileReader();
            reader.onload = () => {
                loadImageIntoEditor(reader.result);
            };
            reader.readAsDataURL(file);
        });
    }

    const canvas = document.getElementById('imageEditorCanvas');
    if (canvas) {
        canvas.addEventListener('mousedown', (e) => {
            editorState.isDragging = true;
            editorState.dragStartX = e.clientX;
            editorState.dragStartY = e.clientY;
        });
        window.addEventListener('mousemove', (e) => {
            if (!editorState.isDragging) return;
            const dx = e.clientX - editorState.dragStartX;
            const dy = e.clientY - editorState.dragStartY;
            editorState.dragStartX = e.clientX;
            editorState.dragStartY = e.clientY;
            editorState.panX += dx;
            editorState.panY += dy;
            editorState.hasVisualChange = true;
            renderEditorCanvas();
        });
        window.addEventListener('mouseup', () => {
            editorState.isDragging = false;
        });
    }

    loadAdminGallery();
});

function setupUploadPreview(inputId, stripId, imgId, nameId) {
    const input = document.getElementById(inputId);
    const strip = document.getElementById(stripId);
    const img = document.getElementById(imgId);
    const nameEl = document.getElementById(nameId);
    if (!input || !strip || !img) return;

    input.addEventListener('change', () => {
        const file = input.files[0];
        if (!file) {
            resetUploadPreview(stripId, imgId);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            img.src = reader.result;
            if (nameEl) nameEl.textContent = file.name;
            strip.classList.add('visible');
        };
        reader.readAsDataURL(file);
    });
}

function resetUploadPreview(stripId, imgId) {
    const strip = document.getElementById(stripId);
    const img = document.getElementById(imgId);
    if (strip) strip.classList.remove('visible');
    if (img) img.src = '';
}

function showGalleryFeedback(message, type = 'success') {
    const banner = document.getElementById('galleryFeedbackBanner');
    const textEl = document.getElementById('galleryFeedbackText');
    if (!banner || !textEl) return;
    banner.className = `admin-feedback-banner visible ${type}`;
    textEl.textContent = message;
}

function hideGalleryFeedback() {
    const banner = document.getElementById('galleryFeedbackBanner');
    if (banner) banner.className = 'admin-feedback-banner';
}

function switchGalleryRoom(room) {
    document.querySelectorAll('.gallery-room-tab').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-room') === room);
    });
    const landingEl = document.getElementById('room-landing');
    const userEl = document.getElementById('room-user');
    if (landingEl) landingEl.style.display = (room === 'all' || room === 'landing') ? 'block' : 'none';
    if (userEl) userEl.style.display = (room === 'all' || room === 'user') ? 'block' : 'none';
}

async function submitNewGalleryImage(formData) {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/gallery`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${adminToken}` },
            body: formData
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showGalleryFeedback(data.message || 'Unable to upload image.', 'error');
            return false;
        }
        showGalleryFeedback(data.message || 'Image uploaded!', 'success');
        await loadAdminGallery();
        return true;
    } catch (err) {
        console.error('Upload error:', err);
        showGalleryFeedback('Error uploading image.', 'error');
        return false;
    }
}

async function loadAdminGallery() {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/gallery`, {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.status === 401 || res.status === 403) {
            window.location.href = 'admin-signin.html';
            return;
        }

        const data = await res.json();
        landingImages = Array.isArray(data.landingImages)
            ? data.landingImages
            : (data.images || []).filter(i => (i.section || 'landing') === 'landing');
        userImages = Array.isArray(data.userImages)
            ? data.userImages
            : (data.images || []).filter(i => i.section === 'user');

        const landingBadge = document.getElementById('landingCountBadge');
        const userBadge = document.getElementById('userCountBadge');
        if (landingBadge) landingBadge.textContent = String(landingImages.length);
        if (userBadge) userBadge.textContent = String(userImages.length);

        renderSectionGrid('landing', landingImages, 'landing-gallery-grid');
        renderSectionGrid('user', userImages, 'user-gallery-grid');
    } catch (err) {
        console.error('Error loading gallery:', err);
        showGalleryFeedback('Error loading gallery images.', 'error');
    }
}

function renderSectionGrid(section, images, containerId) {
    const grid = document.getElementById(containerId);
    if (!grid) return;

    if (images.length === 0) {
        grid.innerHTML = `<p style="color:#6B6B7B;font-size:0.95rem;">No images in ${section === 'user' ? 'User Page Gallery' : 'Landing Page Images'} yet. Upload one above.</p>`;
        return;
    }

    grid.innerHTML = images.map((img, idx) => {
        const isHero = section === 'landing' && idx < 4;
        const badgeText = section === 'landing'
            ? (isHero ? `Hero Slot #${idx + 1}` : `Full Gallery #${idx + 1}`)
            : `User Slot #${idx + 1} · ${img.category || 'Artwork'}`;
        const confirmingDelete = pendingDeleteIds.has(img.id);

        return `
            <div class="gallery-admin-card" data-card-id="${escapeHtml(img.id)}">
                <div class="gallery-preview-wrap">
                    <img src="${escapeHtml(img.image_url)}" alt="${escapeHtml(img.title)}" class="gallery-admin-preview" onclick="openImageEditor('${escapeHtml(img.id)}')">
                    <span class="gallery-slot-badge ${isHero ? 'hero' : ''}">${escapeHtml(badgeText)}</span>
                </div>
                <div>
                    <div class="gallery-card-meta-title">${escapeHtml(img.title || 'Untitled Artwork')}</div>
                    ${img.description ? `<div class="gallery-card-meta-sub">${escapeHtml(img.description)}</div>` : ''}
                </div>
                <div class="gallery-card-actions">
                    <button type="button" class="btn-gallery-edit" onclick="openImageEditor('${escapeHtml(img.id)}')">Edit Image</button>
                    <label class="btn-gallery-replace">
                        Replace
                        <input type="file" accept="image/*" style="display:none;" onchange="quickReplaceImage('${escapeHtml(img.id)}', this)">
                    </label>
                    <button type="button" class="btn-gallery-move" title="Move Left" ${idx === 0 ? 'disabled' : ''} onclick="moveGalleryImage('${section}', '${escapeHtml(img.id)}', -1)">&larr;</button>
                    <button type="button" class="btn-gallery-move" title="Move Right" ${idx === images.length - 1 ? 'disabled' : ''} onclick="moveGalleryImage('${section}', '${escapeHtml(img.id)}', 1)">&rarr;</button>
                </div>
                <div class="gallery-card-actions">
                    ${confirmingDelete ? `
                        <button type="button" class="btn-gallery-danger" style="flex:1;background:#DC2626;color:#fff;border-color:#DC2626;" onclick="removeGalleryImage('${escapeHtml(img.id)}')">Confirm Remove</button>
                        <button type="button" class="btn-gallery-move" onclick="cancelRemoveImage('${escapeHtml(img.id)}')">Cancel</button>
                    ` : `
                        <button type="button" class="btn-gallery-danger" style="width:100%;" onclick="requestRemoveImage('${escapeHtml(img.id)}')">Remove</button>
                    `}
                </div>
            </div>
        `;
    }).join('');
}

async function quickReplaceImage(id, inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    const adminToken = localStorage.getItem('adminToken');
    const formData = new FormData();
    formData.append('image', file);

    try {
        const res = await fetch(`${API_URL}/admin/gallery/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${adminToken}` },
            body: formData
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showGalleryFeedback(data.message || 'Unable to replace image.', 'error');
            return;
        }
        showGalleryFeedback('Image replaced successfully!', 'success');
        await loadAdminGallery();
    } catch (err) {
        console.error('Replace error:', err);
        showGalleryFeedback('Error replacing image.', 'error');
    }
}

async function moveGalleryImage(section, id, delta) {
    const list = section === 'user' ? [...userImages] : [...landingImages];
    const idx = list.findIndex(item => item.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;

    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);

    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/gallery/reorder`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({
                section,
                orderedIds: list.map(i => i.id)
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showGalleryFeedback(data.message || 'Unable to reorder images.', 'error');
            return;
        }
        await loadAdminGallery();
    } catch (err) {
        console.error('Reorder error:', err);
        showGalleryFeedback('Error reordering images.', 'error');
    }
}

function requestRemoveImage(id) {
    pendingDeleteIds.add(id);
    renderSectionGrid('landing', landingImages, 'landing-gallery-grid');
    renderSectionGrid('user', userImages, 'user-gallery-grid');
}

function cancelRemoveImage(id) {
    pendingDeleteIds.delete(id);
    renderSectionGrid('landing', landingImages, 'landing-gallery-grid');
    renderSectionGrid('user', userImages, 'user-gallery-grid');
}

async function removeGalleryImage(id) {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/gallery/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showGalleryFeedback(data.message || 'Unable to remove image.', 'error');
            return;
        }
        pendingDeleteIds.delete(id);
        showGalleryFeedback('Image removed from gallery.', 'success');
        await loadAdminGallery();
    } catch (err) {
        console.error('Delete error:', err);
        showGalleryFeedback('Error removing image.', 'error');
    }
}

/* ==================== INTERACTIVE IMAGE EDITOR ==================== */

function findImageById(id) {
    return landingImages.find(i => i.id === id) || userImages.find(i => i.id === id);
}

function openImageEditor(id) {
    const item = findImageById(id);
    if (!item) return;

    editorState.id = item.id;
    editorState.originalUrl = item.image_url;
    editorState.replacedFile = null;
    resetEditorTransforms(false);

    document.getElementById('editorModalTitle').textContent = `Edit Image — ${item.title || 'Artwork'}`;
    document.getElementById('editorTitle').value = item.title || '';
    document.getElementById('editorSection').value = item.section || 'landing';
    document.getElementById('editorCategory').value = item.category || 'Portraits';
    document.getElementById('editorDescription').value = item.description || '';
    const replaceInput = document.getElementById('editorReplaceFile');
    if (replaceInput) replaceInput.value = '';

    document.getElementById('imageEditorModal').classList.add('open');
    loadImageIntoEditor(item.image_url);
}

function closeImageEditor() {
    document.getElementById('imageEditorModal').classList.remove('open');
    editorState.id = null;
    editorState.imgEl = null;
    editorState.replacedFile = null;
}

function loadImageIntoEditor(src) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        editorState.imgEl = img;
        renderEditorCanvas();
    };
    img.src = src;
}

function resetEditorTransforms(rerender = true) {
    editorState.rotation = 0;
    editorState.flipH = false;
    editorState.flipV = false;
    editorState.aspect = 'original';
    editorState.zoom = 100;
    editorState.panX = 0;
    editorState.panY = 0;
    editorState.brightness = 100;
    editorState.contrast = 100;
    editorState.saturation = 100;
    editorState.hasVisualChange = Boolean(editorState.replacedFile);

    const setSlider = (id, valId, val) => {
        const el = document.getElementById(id);
        const txt = document.getElementById(valId);
        if (el) el.value = val;
        if (txt) txt.textContent = `${val}%`;
    };
    setSlider('editorZoom', 'editorZoomVal', 100);
    setSlider('editorBrightness', 'editorBrightnessVal', 100);
    setSlider('editorContrast', 'editorContrastVal', 100);
    setSlider('editorSaturation', 'editorSaturationVal', 100);

    document.querySelectorAll('#aspectRatioButtons .editor-tool-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-aspect') === 'original');
    });

    if (rerender) renderEditorCanvas();
}

function rotateEditor(deg) {
    editorState.rotation = (editorState.rotation + deg + 360) % 360;
    editorState.hasVisualChange = true;
    renderEditorCanvas();
}

function toggleFlipH() {
    editorState.flipH = !editorState.flipH;
    editorState.hasVisualChange = true;
    renderEditorCanvas();
}

function toggleFlipV() {
    editorState.flipV = !editorState.flipV;
    editorState.hasVisualChange = true;
    renderEditorCanvas();
}

function setEditorAspect(aspect) {
    editorState.aspect = aspect;
    editorState.hasVisualChange = true;
    document.querySelectorAll('#aspectRatioButtons .editor-tool-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-aspect') === aspect);
    });
    renderEditorCanvas();
}

function onEditorSliderChange() {
    editorState.zoom = Number(document.getElementById('editorZoom')?.value || 100);
    editorState.brightness = Number(document.getElementById('editorBrightness')?.value || 100);
    editorState.contrast = Number(document.getElementById('editorContrast')?.value || 100);
    editorState.saturation = Number(document.getElementById('editorSaturation')?.value || 100);

    document.getElementById('editorZoomVal').textContent = `${editorState.zoom}%`;
    document.getElementById('editorBrightnessVal').textContent = `${editorState.brightness}%`;
    document.getElementById('editorContrastVal').textContent = `${editorState.contrast}%`;
    document.getElementById('editorSaturationVal').textContent = `${editorState.saturation}%`;

    editorState.hasVisualChange = true;
    renderEditorCanvas();
}

function getCanvasTargetDimensions(img, maxSide) {
    const rotated = editorState.rotation === 90 || editorState.rotation === 270;
    const natW = rotated ? img.naturalHeight : img.naturalWidth;
    const natH = rotated ? img.naturalWidth : img.naturalHeight;

    let ratio = natW / Math.max(1, natH);
    if (editorState.aspect === '1:1') ratio = 1;
    else if (editorState.aspect === '4:3') ratio = 4 / 3;
    else if (editorState.aspect === '16:9') ratio = 16 / 9;

    let w, h;
    if (ratio >= 1) {
        w = maxSide;
        h = Math.round(maxSide / ratio);
    } else {
        h = maxSide;
        w = Math.round(maxSide * ratio);
    }
    return { width: w, height: h, natW, natH };
}

function drawEditedImageToCanvas(canvas, maxSide) {
    const img = editorState.imgEl;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    const { width, height, natW, natH } = getCanvasTargetDimensions(img, maxSide);
    canvas.width = width;
    canvas.height = height;

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.filter = `brightness(${editorState.brightness}%) contrast(${editorState.contrast}%) saturate(${editorState.saturation}%)`;

    // Cover-fit image inside target aspect canvas, then apply zoom & pan
    const baseScale = Math.max(width / natW, height / natH);
    const scale = baseScale * (editorState.zoom / 100);
    const panScale = maxSide / 520;

    ctx.translate(width / 2 + editorState.panX * panScale, height / 2 + editorState.panY * panScale);
    ctx.rotate((editorState.rotation * Math.PI) / 180);
    ctx.scale(editorState.flipH ? -scale : scale, editorState.flipV ? -scale : scale);

    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
}

function renderEditorCanvas() {
    const canvas = document.getElementById('imageEditorCanvas');
    drawEditedImageToCanvas(canvas, 520);
}

async function saveEditorChanges() {
    if (!editorState.id) return;
    const saveBtn = document.getElementById('editorSaveBtn');
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
    }

    const adminToken = localStorage.getItem('adminToken');
    const title = document.getElementById('editorTitle').value.trim();
    const section = document.getElementById('editorSection').value;
    const category = document.getElementById('editorCategory').value;
    const description = document.getElementById('editorDescription').value.trim();

    const formData = new FormData();
    formData.append('title', title);
    formData.append('section', section);
    formData.append('category', category);
    formData.append('description', description);

    try {
        if (editorState.hasVisualChange && editorState.imgEl) {
            const exportCanvas = document.createElement('canvas');
            const targetSize = Math.min(1400, Math.max(800, editorState.imgEl.naturalWidth || 1000, editorState.imgEl.naturalHeight || 1000));
            drawEditedImageToCanvas(exportCanvas, targetSize);

            const blob = await new Promise((resolve) => exportCanvas.toBlob(resolve, 'image/jpeg', 0.92));
            if (blob) {
                formData.append('image', blob, `edited_${Date.now()}.jpg`);
            } else if (editorState.replacedFile) {
                formData.append('image', editorState.replacedFile);
            }
        }

        const res = await fetch(`${API_URL}/admin/gallery/${encodeURIComponent(editorState.id)}`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${adminToken}` },
            body: formData
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showGalleryFeedback(data.message || 'Unable to save image edits.', 'error');
            return;
        }

        closeImageEditor();
        showGalleryFeedback('Gallery image updated!', 'success');
        await loadAdminGallery();
    } catch (err) {
        console.error('Save editor error:', err);
        showGalleryFeedback('Error saving image changes.', 'error');
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save Edited Image';
        }
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
