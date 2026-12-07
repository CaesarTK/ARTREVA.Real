// Admin Gallery Management JavaScript
const API_URL = '/api';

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
            if (confirm('Do you want to sign out?')) {
                localStorage.removeItem('adminToken');
                localStorage.removeItem('admin');
                localStorage.removeItem('adminLoggedIn');
                localStorage.removeItem('adminEmail');
                window.location.href = 'admin-signin.html';
            }
        });
    }

    const addForm = document.getElementById('add-gallery-form');
    if (addForm) {
        addForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = document.getElementById('new-gallery-title').value.trim();
            const fileInput = document.getElementById('new-gallery-file');
            const urlInput = document.getElementById('new-gallery-url').value.trim();

            if (!fileInput.files[0] && !urlInput) {
                alert('Please select an image file or enter an image URL.');
                return;
            }

            const formData = new FormData();
            formData.append('title', title);
            if (fileInput.files[0]) {
                formData.append('image', fileInput.files[0]);
            } else {
                formData.append('imageUrl', urlInput);
            }

            const res = await fetch(`${API_URL}/admin/gallery`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${adminToken}` },
                body: formData
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                alert(data.message || 'Unable to add gallery image.');
                return;
            }

            addForm.reset();
            await loadAdminGallery();
        });
    }

    loadAdminGallery();
});

async function loadAdminGallery() {
    const adminToken = localStorage.getItem('adminToken');
    const grid = document.getElementById('admin-gallery-grid');
    if (!grid) return;

    const res = await fetch(`${API_URL}/admin/gallery`, {
        headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    if (res.status === 401 || res.status === 403) {
        window.location.href = 'admin-signin.html';
        return;
    }

    const data = await res.json();
    const images = data.success && Array.isArray(data.images) ? data.images : [];

    if (images.length === 0) {
        grid.innerHTML = '<p style="color:#666;">No gallery images yet. Add one above.</p>';
        return;
    }

    grid.innerHTML = images.map((img, idx) => `
        <div class="gallery-admin-card">
            <img src="${escapeHtml(img.image_url)}" alt="${escapeHtml(img.title)}" class="gallery-admin-preview">
            <div style="font-size: 0.8rem; color: #6B6B7B;">Slot #${idx + 1} ${idx < 4 ? '(Shown on Home Hero)' : '(In Full Gallery)'}</div>
            <input type="text" id="title-${escapeHtml(img.id)}" class="gallery-input" value="${escapeHtml(img.title || '')}" placeholder="Image title">
            <input type="file" id="file-${escapeHtml(img.id)}" accept="image/*" class="gallery-input">
            <div class="gallery-card-actions">
                <button type="button" class="btn-gallery-secondary" onclick="saveGalleryImage('${escapeHtml(img.id)}')">Save / Replace</button>
                <button type="button" class="btn-gallery-danger" onclick="removeGalleryImage('${escapeHtml(img.id)}')">Remove</button>
            </div>
        </div>
    `).join('');
}

async function saveGalleryImage(id) {
    const adminToken = localStorage.getItem('adminToken');
    const title = document.getElementById(`title-${id}`)?.value.trim() || '';
    const fileInput = document.getElementById(`file-${id}`);

    const formData = new FormData();
    formData.append('title', title);
    if (fileInput && fileInput.files[0]) {
        formData.append('image', fileInput.files[0]);
    }

    const res = await fetch(`${API_URL}/admin/gallery/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${adminToken}` },
        body: formData
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
        alert(data.message || 'Unable to update image.');
        return;
    }

    await loadAdminGallery();
}

async function removeGalleryImage(id) {
    if (!confirm('Remove this image from the gallery?')) return;
    const adminToken = localStorage.getItem('adminToken');
    const res = await fetch(`${API_URL}/admin/gallery/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${adminToken}` }
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
        alert(data.message || 'Unable to remove image.');
        return;
    }
    await loadAdminGallery();
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
