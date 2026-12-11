// Request Deduplication & Short-Lived Read Cache (Eliminates duplicate API bursts on page load)
(function initArtrevaRequestDedupe() {
    if (window.ArtrevaFetch || typeof window.fetch !== 'function') return;

    const nativeFetch = window.fetch.bind(window);
    const inFlight = new Map();
    const responseCache = new Map();
    const CACHE_TTL_MS = 2500;

    function normalizeUrl(rawUrl) {
        try {
            const url = new URL(String(rawUrl || ''), window.location.origin);
            url.searchParams.delete('_t');
            url.searchParams.delete('cb');
            return `${url.pathname}${url.search}`;
        } catch (_e) {
            return String(rawUrl || '');
        }
    }

    function getAuthScope(headers) {
        if (!headers) return '';
        if (typeof Headers !== 'undefined' && headers instanceof Headers) {
            return headers.get('Authorization') || headers.get('authorization') || '';
        }
        if (Array.isArray(headers)) {
            const found = headers.find(([k]) => String(k).toLowerCase() === 'authorization');
            return found ? found[1] : '';
        }
        return headers.Authorization || headers.authorization || '';
    }

    function clearCache(prefix = '') {
        if (!prefix) {
            responseCache.clear();
            inFlight.clear();
            return;
        }
        for (const key of responseCache.keys()) {
            if (key.includes(prefix)) responseCache.delete(key);
        }
    }

    function buildResponse(snapshot) {
        const headers = new Headers(snapshot.headers);
        return new Response(snapshot.body.slice(0), {
            status: snapshot.status,
            statusText: snapshot.statusText,
            headers
        });
    }

    window.fetch = function dedupedFetch(input, init = {}) {
        const rawUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        const method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();

        // Only coalesce same-origin /api GET requests; invalidate short read cache on mutations
        let parsedUrl = null;
        try {
            parsedUrl = new URL(rawUrl, window.location.origin);
        } catch (_e) {
            return nativeFetch(input, init);
        }

        const isApiCall = parsedUrl.origin === window.location.origin && parsedUrl.pathname.startsWith('/api/');
        if (!isApiCall) {
            return nativeFetch(input, init);
        }

        if (method !== 'GET') {
            clearCache();
            return nativeFetch(input, init);
        }

        if (init && init.skipDedupe === true) {
            return nativeFetch(input, init);
        }

        const normPath = normalizeUrl(parsedUrl.href);
        const authScope = getAuthScope(init && init.headers);
        const cacheKey = `${normPath}::${authScope ? authScope.slice(-16) : 'anon'}`;

        const cached = responseCache.get(cacheKey);
        if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
            return Promise.resolve(buildResponse(cached.snapshot));
        }

        if (inFlight.has(cacheKey)) {
            return inFlight.get(cacheKey).then(snapshot => buildResponse(snapshot));
        }

        const promise = nativeFetch(input, init)
            .then(async (res) => {
                const buf = await res.arrayBuffer();
                const headers = [];
                res.headers.forEach((value, key) => {
                    headers.push([key, value]);
                });
                const snapshot = {
                    status: res.status,
                    statusText: res.statusText,
                    headers,
                    body: buf
                };
                if (res.ok || res.status === 404) {
                    responseCache.set(cacheKey, { ts: Date.now(), snapshot });
                }
                return snapshot;
            })
            .finally(() => {
                inFlight.delete(cacheKey);
            });

        inFlight.set(cacheKey, promise);
        return promise.then(snapshot => buildResponse(snapshot));
    };

    window.ArtrevaFetch = {
        clear: () => clearCache(''),
        invalidate: (prefix) => clearCache(prefix || '')
    };
})();
