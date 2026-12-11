// Isolate third-party browser extension errors (e.g., MetaMask inpage.js) so they do not disrupt the app preview
(function () {
    function isExtensionStackOrSource(text) {
        if (!text || typeof text !== 'string') return false;
        return (
            text.indexOf('chrome-extension://') !== -1 ||
            text.indexOf('moz-extension://') !== -1 ||
            text.indexOf('safari-extension://') !== -1 ||
            text.indexOf('Failed to connect to MetaMask') !== -1
        );
    }

    window.addEventListener('error', function (event) {
        var filename = event && event.filename ? String(event.filename) : '';
        var message = event && event.message ? String(event.message) : '';
        var stack = event && event.error && event.error.stack ? String(event.error.stack) : '';
        if (isExtensionStackOrSource(filename) || isExtensionStackOrSource(stack) || isExtensionStackOrSource(message)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);

    window.addEventListener('unhandledrejection', function (event) {
        var reason = event ? event.reason : null;
        var message = reason && reason.message ? String(reason.message) : String(reason || '');
        var stack = reason && reason.stack ? String(reason.stack) : '';
        if (isExtensionStackOrSource(stack) || isExtensionStackOrSource(message)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
})();
