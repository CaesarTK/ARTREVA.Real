// Commission Request JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    const token = localStorage.getItem('token');
    if (!token) {
        window.location.href = `signin.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
    }

    const params = new URLSearchParams(window.location.search);
    const artistId = params.get('artistId');
    const subtitleEl = document.querySelector('.form-subtitle');

    if (artistId && subtitleEl) {
        try {
            const res = await fetch(`/api/artists/${encodeURIComponent(artistId)}`);
            const data = await res.json();
            if (data.success && data.artist) {
                const name = data.artist.artist_name || data.artist.user_profiles?.full_name || 'Artist';
                subtitleEl.textContent = `To ${name}`;
            }
        } catch (_err) {}
    }

    const commissionForm = document.getElementById('commission-form');
    const referencePhotoInput = document.getElementById('reference-photo');
    const sizeSelect = document.getElementById('size');
    const budgetInput = document.getElementById('budget');
    const deadlineInput = document.getElementById('deadline');

    referencePhotoInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                const uploadPlaceholder = document.querySelector('.upload-placeholder');
                uploadPlaceholder.innerHTML = `
                    <img src="${event.target.result}" alt="Reference photo" style="max-width: 100%; border-radius: 12px;">
                `;
            };
            reader.readAsDataURL(file);
        }
    });

    budgetInput.addEventListener('input', () => {
        const numbers = budgetInput.value.match(/\d+/g);
        if (numbers && numbers.length > 0) {
            const maxBudget = parseInt(numbers[numbers.length - 1], 10);
            const deposit = Math.floor(maxBudget * 0.3);
            const balance = maxBudget - deposit;
            const paymentAmounts = document.querySelectorAll('.payment-amount');
            if (paymentAmounts.length >= 2) {
                paymentAmounts[0].textContent = `₦${deposit.toLocaleString()}`;
                paymentAmounts[1].textContent = `₦${balance.toLocaleString()}`;
            }
        }
    });

    const today = new Date().toISOString().split('T')[0];
    deadlineInput.setAttribute('min', today);

    commissionForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!artistId) {
            alert('Please select an artist from Explore first.');
            window.location.href = 'client-dashboard.html';
            return;
        }

        const termsCheckbox = document.getElementById('commission-terms');
        if (!termsCheckbox.checked) {
            alert('Please agree to the commission terms');
            return;
        }

        const submitBtn = commissionForm.querySelector('button[type="submit"]');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending request...';
        }

        const formData = new FormData();
        formData.append('artistId', artistId);
        formData.append('size', sizeSelect.value);
        formData.append('budget', budgetInput.value);
        formData.append('deadline', deadlineInput.value);
        if (referencePhotoInput.files[0]) {
            formData.append('referencePhoto', referencePhotoInput.files[0]);
        }

        try {
            const res = await fetch('/api/commissions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`
                },
                body: formData
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                alert(data.message || 'Unable to submit commission request.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Send request';
                }
                return;
            }

            alert('Commission request sent!');
            window.location.href = 'orders.html';
        } catch (err) {
            console.error('Commission submit error:', err);
            alert('Unable to connect to server.');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Send request';
            }
        }
    });
});
