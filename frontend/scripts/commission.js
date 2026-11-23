// Commission Request JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Commission request form loaded');

    const commissionForm = document.getElementById('commission-form');
    const referencePhotoInput = document.getElementById('reference-photo');
    const uploadLabel = document.querySelector('.upload-label');
    const sizeSelect = document.getElementById('size');
    const budgetInput = document.getElementById('budget');
    const deadlineInput = document.getElementById('deadline');

    // Handle file upload preview
    referencePhotoInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        
        if (file) {
            console.log('Reference photo selected:', file.name);
            
            // Create preview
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

    // Calculate payment breakdown based on budget
    budgetInput.addEventListener('input', () => {
        const budgetValue = budgetInput.value;
        // Extract numeric values from input
        const numbers = budgetValue.match(/\d+/g);
        
        if (numbers && numbers.length > 0) {
            const maxBudget = parseInt(numbers[numbers.length - 1]);
            const deposit = Math.floor(maxBudget * 0.3); // 30% deposit
            const balance = maxBudget - deposit;
            
            // Update payment display
            const paymentAmounts = document.querySelectorAll('.payment-amount');
            if (paymentAmounts.length >= 2) {
                paymentAmounts[0].textContent = `₦${deposit.toLocaleString()}`;
                paymentAmounts[1].textContent = `₦${balance.toLocaleString()}`;
            }
        }
    });

    // Set minimum date for deadline (today)
    const today = new Date().toISOString().split('T')[0];
    deadlineInput.setAttribute('min', today);

    // Form submission
    commissionForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        // Validate file upload
        if (!referencePhotoInput.files[0]) {
            alert('Please upload a reference photo');
            return;
        }

        // Validate terms checkbox
        const termsCheckbox = document.getElementById('commission-terms');
        if (!termsCheckbox.checked) {
            alert('Please agree to the commission terms');
            return;
        }

        // Collect form data
        const formData = new FormData();
        formData.append('referencePhoto', referencePhotoInput.files[0]);
        formData.append('size', sizeSelect.value);
        formData.append('budget', budgetInput.value);
        formData.append('deadline', deadlineInput.value);
        formData.append('terms', termsCheckbox.checked);

        console.log('Commission request submitted');
        
        // TODO: Send to backend API
        alert('Commission request functionality will be connected to backend');
        
        // On success, redirect to orders page
        // window.location.href = 'orders.html';
    });
});
