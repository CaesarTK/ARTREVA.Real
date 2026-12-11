// Artist Application JavaScript
function showApplicationError(msg) {
    const banner = document.getElementById('application-error-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.style.display = 'block';
    banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideApplicationError() {
    const banner = document.getElementById('application-error-banner');
    if (banner) {
        banner.style.display = 'none';
        banner.textContent = '';
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showAuthGate(applicationForm) {
    const authGate = document.getElementById('application-auth-gate');
    if (authGate) authGate.style.display = 'block';
    if (applicationForm) applicationForm.style.display = 'none';
}

document.addEventListener('DOMContentLoaded', async () => {
    const applicationForm = document.getElementById('artist-application-form');
    const token = localStorage.getItem('token');
    if (!token || token === 'undefined' || token === 'null') {
        showAuthGate(applicationForm);
        return;
    }

    const portfolioFilesInput = document.getElementById('portfolioFiles');
    const filePreview = document.getElementById('filePreview');
    const pendingCard = document.getElementById('application-pending-card');
    const sentModal = document.getElementById('application-sent-modal');
    const closeSentModalBtn = document.getElementById('close-sent-modal');
    let uploadedFiles = [];

    // Verify user session & populate account bar
    try {
        const meRes = await fetch('/api/auth/me?_t=' + Date.now(), {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token.trim()}` }
        });

        if (meRes.status === 401 || meRes.status === 403) {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            showAuthGate(applicationForm);
            return;
        }

        const meData = await meRes.json().catch(() => ({}));
        if (meData.success && meData.user) {
            const user = meData.user;
            localStorage.setItem('user', JSON.stringify(user));

            if (user.role === 'artist') {
                window.location.replace('artist-profile.html');
                return;
            }

            const accountBar = document.getElementById('applicant-account-bar');
            const accountEmail = document.getElementById('applicant-account-email');
            if (accountEmail) accountEmail.textContent = user.email || user.fullName || '';
            if (accountBar) accountBar.style.display = 'flex';

            const emailInput = document.querySelector('input[name="emailAddress"]');
            if (emailInput && !emailInput.value && user.email) emailInput.value = user.email;

            const legalNameInput = document.querySelector('input[name="fullLegalName"]');
            if (legalNameInput && !legalNameInput.value && user.fullName) legalNameInput.value = user.fullName;

            const applicantNameInput = document.querySelector('input[name="applicantName"]');
            if (applicantNameInput && !applicantNameInput.value && user.fullName) applicantNameInput.value = user.fullName;
        }
    } catch (_err) {
        // Allow form render if transient network check fails; submit will still enforce auth
    } finally {
        document.documentElement.classList.remove('loading-application');
    }

    const switchSignupBtn = document.getElementById('switch-signup-btn');
    if (switchSignupBtn) {
        switchSignupBtn.addEventListener('click', () => {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.href = 'signup.html?redirect=artist-application.html';
        });
    }

    // Check if an application is already pending or approved
    try {
        const appRes = await fetch('/api/artists/application?_t=' + Date.now(), {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token.trim()}` }
        });
        if (appRes.ok) {
            const appData = await appRes.json().catch(() => ({}));
            const existingApp = appData.application;
            if (existingApp && existingApp.application_status === 'pending') {
                if (applicationForm) applicationForm.style.display = 'none';
                const introText = document.querySelector('.intro-text');
                if (introText) introText.style.display = 'none';
                if (pendingCard) pendingCard.style.display = 'block';
                return;
            }
            if (existingApp && existingApp.application_status === 'approved' && existingApp.artist_activated) {
                window.location.replace('artist-profile.html');
                return;
            }
        }
    } catch (_err) {}

    if (closeSentModalBtn && sentModal) {
        closeSentModalBtn.addEventListener('click', () => {
            sentModal.style.display = 'none';
        });
        sentModal.addEventListener('click', (e) => {
            if (e.target === sentModal) sentModal.style.display = 'none';
        });
    }

    // Portfolio File Upload Handling
    if (portfolioFilesInput && filePreview) {
        portfolioFilesInput.addEventListener('change', (e) => {
            hideApplicationError();
            const files = Array.from(e.target.files);
            filePreview.innerHTML = '';
            uploadedFiles = [];

            files.forEach((file) => {
                const fileSize = (file.size / (1024 * 1024)).toFixed(2);
                const fileExt = file.name.split('.').pop().toLowerCase();
                const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(fileExt);
                const isVideo = ['mp4', 'mov'].includes(fileExt);

                const previewItem = document.createElement('div');
                previewItem.className = 'file-preview-item';

                let isValid = true;
                let errorMsg = '';

                if (isImage && file.size > 2 * 1024 * 1024) {
                    isValid = false;
                    errorMsg = 'Image must be under 2MB';
                    previewItem.classList.add('error');
                } else if (isVideo && file.size > 10 * 1024 * 1024) {
                    isValid = false;
                    errorMsg = 'Video must be under 10MB';
                    previewItem.classList.add('error');
                } else if (!isImage && !isVideo) {
                    isValid = false;
                    errorMsg = 'Invalid file type';
                    previewItem.classList.add('error');
                } else {
                    previewItem.classList.add('success');
                    uploadedFiles.push(file);
                }

                const fileType = isImage ? 'Image' : isVideo ? 'Video' : 'Invalid';
                previewItem.innerHTML = `
                    <strong>${escapeHtml(fileType)}</strong><br>
                    ${escapeHtml(file.name)}<br>
                    <span class="file-size">${escapeHtml(fileSize)} MB</span>
                    ${!isValid ? `<br><strong style="color: #d32f2f;">${escapeHtml(errorMsg)}</strong>` : ''}
                `;

                filePreview.appendChild(previewItem);
            });

            const dataTransfer = new DataTransfer();
            uploadedFiles.forEach(file => dataTransfer.items.add(file));
            portfolioFilesInput.files = dataTransfer.files;
        });
    }

    // Form submission
    if (applicationForm) {
        applicationForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            hideApplicationError();

            const declarations = [
                'declaration1', 'declaration2', 'declaration3', 'declaration4',
                'declaration5', 'declaration6', 'declaration7', 'declaration8'
            ];

            for (const decId of declarations) {
                const checkbox = document.querySelector(`input[name="${decId}"]`);
                if (checkbox && !checkbox.checked) {
                    showApplicationError('Please tick all declaration boxes to proceed.');
                    checkbox.focus();
                    return;
                }
            }

            const dobInput = document.querySelector('input[name="dateOfBirth"]');
            if (dobInput && dobInput.value) {
                const dob = new Date(dobInput.value);
                const today = new Date();
                const age = today.getFullYear() - dob.getFullYear();
                const monthDiff = today.getMonth() - dob.getMonth();

                if (age < 18 || (age === 18 && monthDiff < 0)) {
                    showApplicationError('You must be at least 18 years old to apply.');
                    return;
                }
            }

            const formData = new FormData(applicationForm);
            const submitBtn = applicationForm.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Submitting...';
            }

            try {
                const currentToken = localStorage.getItem('token');
                const headers = {};
                if (currentToken) {
                    headers['Authorization'] = `Bearer ${currentToken.trim()}`;
                }

                const response = await fetch('/api/artists/apply', {
                    method: 'POST',
                    headers,
                    body: formData
                });
                const data = await response.json().catch(() => ({}));

                if (!response.ok || !data.success) {
                    showApplicationError(data.message || 'Unable to submit application. Please check your details.');
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Submit Application';
                    }
                    return;
                }

                const introText = document.querySelector('.intro-text');
                const formTitle = document.querySelector('.form-title');
                const successBox = document.getElementById('application-success');

                applicationForm.style.display = 'none';
                if (introText) introText.style.display = 'none';
                if (formTitle) formTitle.style.display = 'none';
                if (successBox) {
                    successBox.style.display = 'block';
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
                if (sentModal) {
                    sentModal.style.display = 'flex';
                }
            } catch (error) {
                console.error('Artist application submit error:', error);
                showApplicationError('Unable to connect to server. Please try again.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Submit Application';
                }
            }
        });
    }

    // Auto-format phone number
    const phoneInput = document.querySelector('input[name="phoneNumber"]');
    if (phoneInput) {
        phoneInput.addEventListener('input', (e) => {
            let value = e.target.value.replace(/\D/g, '');
            if (value.startsWith('234')) {
                value = value.slice(3);
            } else if (value.startsWith('0')) {
                value = value.slice(1);
            }
            if (value.length > 0) {
                e.target.value = '+234 ' + (value.match(/.{1,3}/g)?.join(' ') || value);
            }
        });
    }

    // Set today's date as default for signature date
    const signatureDateInput = document.querySelector('input[name="signatureDate"]');
    if (signatureDateInput) {
        signatureDateInput.value = new Date().toISOString().split('T')[0];
    }

    // Validate date of birth (must be 18+)
    const dobInput = document.querySelector('input[name="dateOfBirth"]');
    if (dobInput) {
        const maxDate = new Date();
        maxDate.setFullYear(maxDate.getFullYear() - 18);
        dobInput.max = maxDate.toISOString().split('T')[0];
    }
});
