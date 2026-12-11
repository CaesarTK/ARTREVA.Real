// Commission Request JavaScript (Quotation-first + 100% Full Upfront Payment via Paystack)
document.addEventListener('DOMContentLoaded', async () => {
    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (!token) {
        window.location.href = `signin.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
    }

    const safetyNoticeEl = document.getElementById('commission-safety-notice');
    if (safetyNoticeEl && window.ArtrevaSafety) {
        safetyNoticeEl.innerHTML = window.ArtrevaSafety.renderSafetyNoticeMarkup(false);
    }

    const params = new URLSearchParams(window.location.search);
    const artistId = params.get('artistId');
    const subtitleEl = document.querySelector('.form-subtitle');
    const backLink = document.getElementById('commission-back-link');
    const successMsgLink = document.getElementById('success-open-messages');

    let targetArtistUserId = '';
    if (artistId) {
        if (backLink) backLink.href = `artist-profile.html?id=${encodeURIComponent(artistId)}`;
        try {
            const res = await fetch(`/api/artists/${encodeURIComponent(artistId)}?_t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json();
            if (data.success && data.artist) {
                const name = data.artist.user_profiles?.full_name || data.artist.artist_name || data.artist.account_name || 'Artist';
                targetArtistUserId = data.artist.user_id || '';
                if (subtitleEl) subtitleEl.textContent = `To ${name}`;
                if (successMsgLink && targetArtistUserId) {
                    successMsgLink.href = `messages.html?to=${encodeURIComponent(targetArtistUserId)}`;
                }
            }
        } catch (_err) {}
    }

    const commissionForm = document.getElementById('commission-form');
    const referencePhotoInput = document.getElementById('reference-photo');
    const uploadPlaceholder = document.getElementById('reference-upload-placeholder');
    const sizeSelect = document.getElementById('size');
    const customSizeGroup = document.getElementById('custom-size-group');
    const customSizeInput = document.getElementById('custom-size');
    const budgetInput = document.getElementById('budget');
    const deadlineInput = document.getElementById('deadline');
    const notesInput = document.getElementById('notes');
    const estRow = document.getElementById('estimated-budget-row');
    const estAmount = document.getElementById('estimated-budget-amount');
    const offPlatformWarnEl = document.getElementById('commission-offplatform-warning');

    const checkOffPlatformInputs = () => {
        if (!offPlatformWarnEl || !window.ArtrevaSafety) return;
        const combined = `${notesInput?.value || ''} ${budgetInput?.value || ''}`;
        const result = window.ArtrevaSafety.detectOffPlatformSolicitation(combined);
        if (result.flagged) {
            offPlatformWarnEl.textContent = result.reminder;
            offPlatformWarnEl.style.display = 'block';
        } else {
            offPlatformWarnEl.style.display = 'none';
            offPlatformWarnEl.textContent = '';
        }
    };

    if (notesInput) notesInput.addEventListener('input', checkOffPlatformInputs);
    if (budgetInput) budgetInput.addEventListener('input', checkOffPlatformInputs);

    if (sizeSelect && customSizeGroup && customSizeInput) {
        sizeSelect.addEventListener('change', () => {
            const isCustom = sizeSelect.value === 'custom';
            customSizeGroup.style.display = isCustom ? 'block' : 'none';
            customSizeInput.required = isCustom;
            if (!isCustom) customSizeInput.value = '';
        });
    }

    if (referencePhotoInput && uploadPlaceholder) {
        referencePhotoInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (event) => {
                    uploadPlaceholder.innerHTML = `
                        <img src="${event.target.result}" alt="Reference photo" style="max-width: 100%; max-height: 260px; object-fit: contain; border-radius: 12px;">
                        <p style="margin-top:0.5rem;font-size:0.84rem;">Tap to change reference photo</p>
                    `;
                };
                reader.readAsDataURL(file);
            }
        });
    }

    if (budgetInput && estRow && estAmount) {
        budgetInput.addEventListener('input', () => {
            const cleaned = budgetInput.value.replace(/,/g, '');
            const numbers = cleaned.match(/\d+/g);
            if (numbers && numbers.length > 0) {
                const parsed = parseInt(numbers[numbers.length - 1], 10);
                if (Number.isFinite(parsed) && parsed > 0) {
                    estAmount.textContent = `₦${parsed.toLocaleString()}`;
                    estRow.style.display = 'flex';
                    return;
                }
            }
            estRow.style.display = 'none';
        });
    }

    const today = new Date().toISOString().split('T')[0];
    if (deadlineInput) deadlineInput.setAttribute('min', today);

    commissionForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideBanner();

        if (!artistId) {
            showBanner('Please select an artist from Explore first.', true);
            return;
        }

        const termsCheckbox = document.getElementById('commission-terms');
        if (!termsCheckbox?.checked) {
            showBanner('Please agree to the commission terms.', true);
            return;
        }

        if (window.ArtrevaSafety) {
            const ackOk = await window.ArtrevaSafety.ensurePolicyAcknowledged(token);
            if (!ackOk) {
                showBanner('Please acknowledge Artreva\'s safety policy before submitting a commission request.', true);
                return;
            }
        }

        const submitBtn = commissionForm.querySelector('button[type="submit"]');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending request...';
        }

        const buildFormData = () => {
            const formData = new FormData();
            formData.append('artistId', artistId);
            formData.append('size', sizeSelect.value);
            if (sizeSelect.value === 'custom' && customSizeInput?.value) {
                formData.append('customSize', customSizeInput.value.trim());
            }
            formData.append('budget', budgetInput.value.trim());
            formData.append('deadline', deadlineInput.value);
            if (notesInput?.value) {
                formData.append('notes', notesInput.value.trim());
            }
            if (referencePhotoInput?.files?.[0]) {
                formData.append('referencePhoto', referencePhotoInput.files[0]);
            }
            return formData;
        };

        try {
            let res = await fetch('/api/commissions', {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
                body: buildFormData()
            });
            let data = await res.json().catch(() => ({}));

            if (res.status === 401 || (res.status === 403 && data.code !== 'SAFETY_POLICY_ACK_REQUIRED')) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                if (data.message) sessionStorage.setItem('authNotice', data.message);
                window.location.replace(`signin.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
                return;
            }

            if (res.status === 403 && data.code === 'SAFETY_POLICY_ACK_REQUIRED' && window.ArtrevaSafety) {
                const ackOk = await window.ArtrevaSafety.ensurePolicyAcknowledged(token);
                if (ackOk) {
                    res = await fetch('/api/commissions', {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` },
                        body: buildFormData()
                    });
                    data = await res.json().catch(() => ({}));
                }
            }

            if (!res.ok || !data.success) {
                showBanner(data.message || 'Unable to submit commission request.', true);
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Send request';
                }
                return;
            }

            const successTextEl = document.getElementById('commission-success-text');
            if (successTextEl && data.safetyWarning) {
                successTextEl.textContent = data.safetyWarning;
            }

            const modal = document.getElementById('commissionSuccessModal');
            if (modal) {
                modal.style.display = 'flex';
            } else {
                window.location.href = 'orders.html';
            }
        } catch (err) {
            console.error('Commission submit error:', err);
            showBanner('Unable to connect to server.', true);
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Send request';
            }
        }
    });
});

function showBanner(msg, isError) {
    const banner = document.getElementById('commission-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideBanner() {
    const banner = document.getElementById('commission-banner');
    if (banner) banner.style.display = 'none';
}
