// Artist Profile JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Artist profile loaded');

    // Get artist ID from URL
    const urlParams = new URLSearchParams(window.location.search);
    const artistId = urlParams.get('id');

    if (artistId) {
        loadArtistProfile(artistId);
    }

    // Load artist profile data
    function loadArtistProfile(id) {
        console.log('Loading artist profile:', id);
        
        // TODO: Fetch artist data from backend
        // For now, showing placeholder data
    }

    // Portfolio item click handlers
    const portfolioItems = document.querySelectorAll('.portfolio-item');
    portfolioItems.forEach(item => {
        item.addEventListener('click', () => {
            // TODO: Open image viewer/lightbox
            console.log('Portfolio item clicked');
        });
    });
});
