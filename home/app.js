(() => {
    'use strict';

    const HOME_BASE = new URL('./home/', window.location.href);
    const SCREENSHOTS_BASE = new URL('screenshots/', HOME_BASE);
    const PLACEHOLDER_IMAGE = new URL('placeholder.png', SCREENSHOTS_BASE).href;
    const VIEWER_BASE = new URL('./viewer/', window.location.href);
    const SETTINGS_URL = new URL('settings.json', VIEWER_BASE);
    const FREE_FLIGHT_URL = new URL('free-flight.json', HOME_BASE);

    const list = document.getElementById('map-list');
    const errorBox = document.getElementById('maps-error');
    const errorText = document.getElementById('maps-error-text');
    const retryButton = document.getElementById('maps-retry');

    let loadToken = 0;

    async function fetchJson(url) {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }

    function mapSettingsUrl(settings, id) {
        const root = new URL(settings.mapDataRoot || '../maps', SETTINGS_URL);
        if (!root.pathname.endsWith('/')) root.pathname += '/';
        return new URL(`${encodeURIComponent(id)}/settings.json`, root);
    }

    function screenshotUrl(map) {
        return new URL(`${encodeURIComponent(map.id)}.webp`, SCREENSHOTS_BASE).href;
    }

    function viewerUrl(map) {
        const url = new URL(VIEWER_BASE.href);

        if (map.freeFlightView && map.freeFlightY !== null && map.startPos) {
            const [x, z] = map.startPos;
            url.hash = [
                map.id,
                x,
                map.freeFlightY,
                z,
                0,
                0,
                '1.57',
                0,
                0,
                'free'
            ].join(':');
        } else {
            url.hash = map.id;
        }

        return url.href;
    }

    async function loadFreeFlightHeights() {
        try {
            const data = await fetchJson(FREE_FLIGHT_URL);
            return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
        } catch (error) {
            console.warn('Не удалось загрузить высоты свободного полёта.', error);
            return {};
        }
    }

    function createMapCard(map) {
        const link = document.createElement('a');
        link.className = 'map-card';
        link.href = viewerUrl(map);
        link.setAttribute('aria-label', `Открыть ${map.name}`);

        const media = document.createElement('span');
        media.className = 'map-card-media';

        const image = document.createElement('img');
        image.className = 'map-card-image';
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.addEventListener('error', () => {
            if (image.dataset.fallback === 'true') return;
            image.dataset.fallback = 'true';
            image.src = PLACEHOLDER_IMAGE;
        }, { once: true });
        image.src = screenshotUrl(map);
        media.append(image);

        const body = document.createElement('span');
        body.className = 'map-card-body';

        const name = document.createElement('span');
        name.className = 'map-name';
        name.textContent = map.name;

        const arrow = document.createElement('span');
        arrow.className = 'map-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.innerHTML = `
            <svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor">
                <rect x="2" y="7" width="8" height="2"/>
                <rect x="9" y="5" width="2" height="6"/>
                <rect x="11" y="6" width="2" height="4"/>
                <rect x="13" y="7" width="2" height="2"/>
            </svg>
        `;

        body.append(name, arrow);
        link.append(media, body);
        return link;
    }

    function showLoading() {
        errorBox.hidden = true;
        list.hidden = false;
        list.setAttribute('aria-busy', 'true');
        list.innerHTML = `
            <div class="skeleton-card" aria-hidden="true">
                <span class="skeleton-media"></span>
                <span class="skeleton-title"></span>
            </div>
            <div class="skeleton-card" aria-hidden="true">
                <span class="skeleton-media"></span>
                <span class="skeleton-title"></span>
            </div>
        `;
    }

    function showError(message) {
        list.hidden = true;
        list.setAttribute('aria-busy', 'false');
        list.replaceChildren();
        errorText.textContent = message;
        errorBox.hidden = false;
    }

    async function loadMaps() {
        const token = ++loadToken;
        showLoading();

        try {
            const [settings, freeFlightHeights] = await Promise.all([
                fetchJson(SETTINGS_URL),
                loadFreeFlightHeights()
            ]);
            if (token !== loadToken) return;

            const ids = Array.isArray(settings.maps)
                ? settings.maps.filter(id => typeof id === 'string' && id.length > 0)
                : [];

            const maps = await Promise.all(ids.map(async (id, order) => {
                try {
                    const data = await fetchJson(mapSettingsUrl(settings, id));
                    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : id;
                    const sorting = Number(data.sorting);
                    const startPos = Array.isArray(data.startPos) && data.startPos.length >= 2
                        ? [Number(data.startPos[0]), Number(data.startPos[1])]
                        : null;
                    const validStartPos = startPos && startPos.every(Number.isFinite) ? startPos : null;
                    const height = freeFlightHeights[id];
                    return {
                        id,
                        order,
                        name,
                        sorting: Number.isFinite(sorting) ? sorting : order,
                        startPos: validStartPos,
                        freeFlightView: data.freeFlightView === true,
                        freeFlightY: typeof height === 'number' && Number.isFinite(height) ? height : null
                    };
                } catch (error) {
                    console.warn(`Не удалось загрузить описание карты "${id}".`, error);
                    return {
                        id,
                        order,
                        name: id,
                        sorting: order,
                        startPos: null,
                        freeFlightView: false,
                        freeFlightY: null
                    };
                }
            }));

            if (token !== loadToken) return;

            maps.sort((a, b) => (a.sorting - b.sorting) || (a.order - b.order));

            if (maps.length === 0) {
                showError('Пока ничего нет.');
                return;
            }

            const fragment = document.createDocumentFragment();
            maps.forEach(map => fragment.append(createMapCard(map)));

            list.replaceChildren(fragment);
            list.hidden = false;
            list.setAttribute('aria-busy', 'false');
            errorBox.hidden = true;
        } catch (error) {
            if (token !== loadToken) return;
            console.error('Не удалось загрузить список карт.', error);
            showError('Не удалось загрузить список. Попробуйте ещё раз.');
        }
    }

    retryButton.addEventListener('click', loadMaps);
    loadMaps();
})();
