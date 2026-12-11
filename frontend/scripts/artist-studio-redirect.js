// Preserves legacy /pages/artist-studio.html bookmarks cleanly without duplicating page state
(() => {
    const target = `artist-profile.html${window.location.search || ''}${window.location.hash || ''}`;
    try {
        window.location.replace(target);
    } catch (_err) {
        window.location.href = target;
    }
})();
