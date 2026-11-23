// Client Dashboard JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Client dashboard loaded');

    const filterTabs = document.querySelectorAll('.tab-btn');
    const searchInput = document.querySelector('.search-input');
    const artistsContainer = document.getElementById('artists-container');

    // Filter tab functionality
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            // Remove active class from all tabs
            filterTabs.forEach(t => t.classList.remove('active'));
            // Add active class to clicked tab
            tab.classList.add('active');
            
            const category = tab.textContent.trim();
            console.log('Filter changed to:', category);
            
            // TODO: Filter artists by category
            loadArtists(category);
        });
    });

    // Search functionality
    searchInput.addEventListener('input', (e) => {
        const searchTerm = e.target.value.toLowerCase();
        console.log('Searching for:', searchTerm);
        
        // TODO: Implement search filtering
    });

    // Load artists function (will connect to backend)
    function loadArtists(category = 'Portraits') {
        // TODO: Fetch artists from backend API
        // For now, showing empty state as requested
        artistsContainer.innerHTML = '';
        console.log('Loading artists for category:', category);
    }

    // Create artist card (for future use when data is available)
    function createArtistCard(artist) {
        return `
            <div class="artist-card" onclick="window.location.href='artist-profile.html?id=${artist.id}'">
                <div class="artist-thumbnail">Portfolio image</div>
                <div class="artist-details">
                    <h3 class="artist-card-name">${artist.name}</h3>
                    <p class="artist-card-meta">${artist.location} · ${artist.medium}</p>
                    <p class="artist-card-price">From ₦${artist.startingPrice} · ${artist.turnaround}</p>
                </div>
            </div>
        `;
    }

    // Initial load
    loadArtists();
});
