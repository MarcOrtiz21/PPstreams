import { test, expect } from '@playwright/test';

const androidAgent = 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0.0.0 Mobile';

async function fixtures(page, options = {}) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ sdk = 'ready', resumed = false, cancel = false, cacheFull = false, desktopHls = false }) => {
    if (desktopHls) {
      Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent.replace('HeadlessChrome/', 'Chrome/') });
    }
    sessionStorage.setItem('stream_password', 'old-browser-password');
    sessionStorage.setItem('stream_sid', 'old-browser-sid');
    sessionStorage.setItem('stream_auth_time', Date.now().toString());
    if (cacheFull) {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('plex_library_full_cache_')) throw new DOMException('Storage full', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    }
    const playing = new WeakMap();
    const sources = new WeakMap();
    HTMLMediaElement.prototype.canPlayType = () => 'probably';
    HTMLMediaElement.prototype.play = function () { playing.set(this, true); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { playing.set(this, false); };
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { get() { return !playing.get(this); } });
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      get() { return sources.get(this) || ''; },
      set(value) { sources.set(this, value); queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))); },
    });
    const listeners = new Map();
    let connected = resumed;
    let mediaSession = null;
    const metrics = { options: 0, requests: 0, ends: 0, loads: [] };
    window.__castMetrics = metrics;
    window.__castListeners = () => Object.fromEntries([...listeners].map(([type, handlers]) => [type, handlers.size]));
    const emit = (type, value) => listeners.get(type)?.forEach(fn => fn(value));
    const session = {
      getMediaSession: () => mediaSession,
      loadMedia: async request => { metrics.loads.push(request.media); mediaSession = { media: request.media }; },
    };
    const context = {
      setOptions: () => metrics.options++,
      getCastState: () => connected ? 'CONNECTED' : 'NOT_CONNECTED',
      getCurrentSession: () => connected ? session : null,
      addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(handler); },
      removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
      requestSession: async () => {
        metrics.requests++;
        if (cancel) throw 'cancel';
        connected = true;
        emit('cast', {});
        emit('session', { sessionState: 'SESSION_STARTED' });
      },
      endCurrentSession: () => {
        connected = false;
        mediaSession = null;
        metrics.ends++;
        emit('cast', {});
        emit('session', { sessionState: 'SESSION_ENDED' });
      },
    };
    window.__endCast = () => context.endCurrentSession(true);
    window.__installCast = () => {
      window.chrome ??= {};
      window.chrome.cast = {
        AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' },
        media: {
          DEFAULT_MEDIA_RECEIVER_APP_ID: 'receiver', StreamType: { LIVE: 'LIVE' },
          HlsSegmentFormat: { FMP4: 'fmp4' }, HlsVideoSegmentFormat: { FMP4: 'fmp4' },
          MediaInfo: class { constructor(url, type) { this.contentId = url; this.contentType = type; } },
          GenericMediaMetadata: class {}, LoadRequest: class { constructor(media) { this.media = media; } },
        },
      };
      window.cast = { framework: {
        CastContext: { getInstance: () => context },
        CastContextEventType: { CAST_STATE_CHANGED: 'cast', SESSION_STATE_CHANGED: 'session' },
        SessionState: { SESSION_STARTED: 'SESSION_STARTED', SESSION_RESUMED: 'SESSION_RESUMED', SESSION_ENDED: 'SESSION_ENDED' },
      } };
      window.__onGCastApiAvailable?.(true);
    };
    if (sdk === 'ready') window.__installCast();
  }, options);

  let authenticated = options.authenticated !== false;
  let issued = 0;
  let sessionExpiry = Date.now() + (options.sessionLifetime ?? 3600000);
  await page.route('**/*', route => route.abort('blockedbyclient'));
  await page.route('https://www.gstatic.com/**', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('https://docs.google.com/**', route => route.fulfill({
    status: options.libraryStatus || 200, contentType: 'text/csv',
    body: '"Título","Año","Idioma","Calidad","lnkf"\n"Película de prueba","2026","","HD","https://example.com/demo"',
  }));
  await page.route('https://ppstreams.test/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') {
      if (route.request().method() === 'DELETE') {
        authenticated = false;
        return route.fulfill({ status: 204 });
      }
      return authenticated
        ? route.fulfill({ json: { authenticated: true, premium: Boolean(options.premium), expiresAt: sessionExpiry } })
        : route.fulfill({ status: 401, json: { error: 'Identifícate con Discord.' } });
    }
    if (url.pathname === '/api/tmdb') return route.fulfill({ json: { tmdbTitle: null, year: '2026', overview: 'Una descripción de prueba.', genres: ['Drama'], rating: '8.0' } });
    if (url.pathname === '/api/playback') {
      if (route.request().method() === 'DELETE') return route.fulfill({ status: 204 });
      const grant = `${++issued}`.padStart(43, 'a');
      const receiver = route.request().postDataJSON().receiver;
      const expiresAt = receiver === 'cast' ? Date.now() + 8 * 60 * 60 * 1000 : sessionExpiry;
      const extension = expiresAt > sessionExpiry ? { sessionExpiresAt: expiresAt } : {};
      sessionExpiry = Math.max(sessionExpiry, expiresAt);
      return route.fulfill({ json: { source: `/api/stream/${grant}/index.m3u8`, grant, expiresAt, ...extension } });
    }
    if (url.pathname.startsWith('/api/stream/')) {
      const fmp4 = options.format !== 'ts';
      return route.fulfill({ contentType: 'application/x-mpegurl', body: `#EXTM3U\n#EXT-X-TARGETDURATION:4\n${fmp4 ? '#EXT-X-MAP:URI="/api/stream/fixture/segment"\n' : ''}#EXTINF:4,\nsegment.${fmp4 ? 'm4s' : 'ts'}` });
    }
    const response = await route.fetch({ url: `http://127.0.0.1:8788${url.pathname}${url.search}` });
    return route.fulfill({ response, headers: { ...response.headers(), 'Referrer-Policy': 'no-referrer' } });
  });
  return errors;
}

test('an already-loaded SDK connects, sends FMP4, pauses local playback and disconnects', async ({ page }, testInfo) => {
  const errors = await fixtures(page);
  const permits = [];
  const revoked = [];
  page.on('request', request => {
    if (!request.url().endsWith('/api/playback')) return;
    if (request.method() === 'POST') permits.push({ body: request.postDataJSON(), origin: request.headers().origin });
    if (request.method() === 'DELETE') revoked.push(request.postDataJSON().grant);
  });
  await page.goto('https://ppstreams.test/directos');
  const cast = page.locator('.plyr__controls').getByRole('button', { name: /Enviar a TV/ });
  const hint = page.locator('.plyr__controls [role="tooltip"]').filter({ hasText: 'Enviar a TV' });
  await expect(cast).toHaveText('');
  await expect(page.locator('.stream-cast + [data-plyr="fullscreen"]')).toHaveCount(1);
  await expect(hint).toBeHidden();
  await cast.focus();
  await expect(hint).toBeVisible();
  await cast.blur();
  await expect(hint).toBeHidden();
  await cast.click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  await expect(page.getByRole('button', { name: 'Desconectar TV' })).toBeEnabled();
  const media = await page.evaluate(() => window.__castMetrics.loads[0]);
  expect(media.hlsVideoSegmentFormat).toBe('fmp4');
  expect(media.contentId).toMatch(/^https:\/\/ppstreams\.test\/api\/stream\/[\w-]{43}\/index\.m3u8$/);
  expect(permits).toEqual(['browser', 'cast'].map(receiver => ({ origin: 'https://ppstreams.test', body: { channel: 'elpintaunas', mode: 'normal', receiver } })));
  expect(await page.evaluate(() => sessionStorage.getItem('stream_sid'))).toBeNull();
  expect(await page.locator('video').evaluate(video => video.paused)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('cast-connected.png') });
  await page.getByRole('button', { name: 'Desconectar TV' }).click();
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeEnabled();
  await expect.poll(() => revoked).toContain(new URL(media.contentId).pathname.split('/')[3]);
  expect(await page.evaluate(() => window.__castMetrics.ends)).toBe(1);
  expect(await page.evaluate(() => window.__castMetrics.options)).toBe(1);
  expect(errors).toEqual([]);
});

test('disconnecting while a playlist is loading cancels it without a spurious error', async ({ page }) => {
  const errors = await fixtures(page);
  let resolveManifest;
  const manifestPending = new Promise(resolve => { resolveManifest = resolve; });
  await page.route('https://ppstreams.test/api/stream/**', async route => {
    if (/\/a{42}1\/index\.m3u8$/.test(new URL(route.request().url()).pathname)) return route.fallback();
    await manifestPending;
    await route.fulfill({ contentType: 'application/x-mpegurl', body: '#EXTM3U\n#EXTINF:4,\nseg.ts' }).catch(() => {});
  });
  await page.goto('https://ppstreams.test/directos');
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  await expect(page.getByRole('button', { name: 'Desconectar TV' })).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.__endCast());
  resolveManifest();
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.__castMetrics.loads.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('late SDK availability activates the existing button without reloading the page', async ({ page }) => {
  const errors = await fixtures(page, { sdk: 'delayed' });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.getByRole('button', { name: 'Buscando TV…' })).toBeDisabled();
  await page.evaluate(() => window.__installCast());
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  expect(errors).toEqual([]);
});

test('Cast can still be controlled after the original browser session deadline', async ({ page }) => {
  const errors = await fixtures(page, { sessionLifetime: 60000 });
  await page.clock.install();
  await page.goto('https://ppstreams.test/directos');
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  await page.clock.fastForward(120000);
  await expect(page.getByRole('button', { name: 'Desconectar TV' })).toBeEnabled();
  await page.getByRole('button', { name: 'Desconectar TV' }).click();
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('retained sessions and returning to Directos do not accumulate listeners or reload the same media', async ({ page }) => {
  const errors = await fixtures(page, { resumed: true });
  await page.goto('https://ppstreams.test/directos');
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  await page.getByRole('link', { name: 'SERIES', exact: true }).first().click();
  await expect.poll(() => page.evaluate(() => window.__castListeners())).toEqual({ cast: 0, session: 0 });
  await page.getByRole('link', { name: 'DIRECTOS', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Desconectar TV' })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.__castListeners())).toEqual({ cast: 1, session: 1 });
  expect(await page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  expect(await page.evaluate(() => window.__castMetrics.options)).toBe(1);
  expect(errors).toEqual([]);
});

test('changing the channel sends the new source to the connected TV once', async ({ page }) => {
  const errors = await fixtures(page, { resumed: true, format: 'ts' });
  await page.goto('https://ppstreams.test/directos');
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  await page.getByRole('combobox').selectOption('elpintaunas_1');
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(2);
  const media = await page.evaluate(() => window.__castMetrics.loads[1]);
  expect(media.customData.broadcast).toBe('elpintaunas_1:normal');
  expect(media.hlsVideoSegmentFormat).toBeUndefined();
  await expect.poll(() => page.evaluate(() => window.__castListeners())).toEqual({ cast: 1, session: 1 });
  expect(errors).toEqual([]);
});

test('cancelling the device picker does not display an error or stop local video', async ({ page }) => {
  const errors = await fixtures(page, { cancel: true });
  await page.goto('https://ppstreams.test/directos');
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  expect(await page.evaluate(() => window.__castMetrics.loads.length)).toBe(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.locator('video').evaluate(video => video.paused)).toBe(false);
  expect(errors).toEqual([]);
});

test('a denied Discord role leaves Directos locked even with old credentials in storage', async ({ page }) => {
  const errors = await fixtures(page, { authenticated: false });
  await page.goto('https://ppstreams.test/directos?login=denied');
  await expect(page.getByRole('alert')).toContainText('Necesitas el rol de Patreon o Colaborador');
  await expect(page.getByRole('link', { name: 'Verificar Rol de Discord' })).toHaveAttribute('href', '/api/auth/discord');
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('stream_password'))).toBeNull();
  await expect(page).toHaveURL('https://ppstreams.test/directos');
  expect(errors).toEqual([]);
});

test('a premium member can choose Normal and sign out from Directos', async ({ page }) => {
  const errors = await fixtures(page, { premium: true });
  const modes = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/playback') && request.method() === 'POST') modes.push(request.postDataJSON().mode);
  });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeEnabled();
  await page.getByRole('button', { name: 'Normal (Público)' }).click();
  await expect.poll(() => modes).toEqual(['premium', 'normal']);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('link', { name: 'Verificar Rol de Discord' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('desktop Chromium uses HLS.js for Premium and shows the stream server error', async ({ page }) => {
  await fixtures(page, { premium: true, desktopHls: true });
  await page.route('https://ppstreams.test/api/stream/*/index.m3u8', route => route.fulfill({
    status: 502, json: { error: 'AngelThump no devolvió una lista HLS válida.' },
  }));
  const request = page.waitForRequest(req => new URL(req.url()).pathname.endsWith('/index.m3u8'));

  await page.goto('https://ppstreams.test/directos');

  expect((await request).resourceType()).toBe('xhr');
  await expect(page.getByRole('alert')).toContainText('AngelThump no devolvió una lista HLS válida.');
});

for (const [device, heights] of [['desktop', [720]], ['desktop', [720, 360]], ['Android', [720, 360]]]) {
  test(`${device} quality menu with ${heights.length} distinct HLS resolutions`, async ({ page }) => {
    const android = device === 'Android';
    await fixtures(page, { premium: true, desktopHls: !android });
    if (android) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(agent => Object.defineProperty(navigator, 'userAgent', { value: agent }), androidAgent);
    }
    const variants = heights.map(height =>
      `#EXT-X-STREAM-INF:BANDWIDTH=${height * 2000},RESOLUTION=${Math.round(height * 16 / 9)}x${height}\n${height}.m3u8`);
    await page.route('https://ppstreams.test/api/stream/*/index.m3u8', route => route.fulfill({
      contentType: 'application/x-mpegurl', body: `#EXTM3U\n${variants.join('\n')}\n`,
    }));
    const manifest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/index.m3u8'));
    await page.goto('https://ppstreams.test/directos');
    expect((await manifest).resourceType()).toBe('xhr');
    await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeEnabled();

    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    if (heights.length === 1) {
      await expect(settings).toBeHidden();
    } else {
      await settings.click();
      await page.getByRole('menuitem', { name: /Quality/ }).click();
      await expect(page.getByRole('menuitemradio', { name: /Auto/ })).toBeVisible();
      await expect(page.getByRole('menuitemradio', { name: /720p/ })).toBeVisible();
      await expect(page.getByRole('menuitemradio', { name: /360p/ })).toBeVisible();
    }
  });
}

test('the mobile native player offers quality and sends that resolution to Cast', async ({ page }) => {
  await fixtures(page, { premium: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://ppstreams.test/api/stream/*/index.m3u8*', route => {
    const quality = new URL(route.request().url()).searchParams.get('quality');
    const variants = (quality ? [Number(quality)] : [720, 360]).map(height =>
      `#EXT-X-STREAM-INF:BANDWIDTH=${height * 2000},RESOLUTION=${Math.round(height * 16 / 9)}x${height}\n${height}.m3u8`);
    return route.fulfill({ contentType: 'application/x-mpegurl', body: `#EXTM3U\n${variants.join('\n')}\n` });
  });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.locator('video')).toHaveAttribute('playsinline', '');
  await expect(page.locator('.stream-player__live-label')).toHaveCount(0);
  await expect(page.locator('.plyr__progress__container')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('menuitem', { name: /Quality/ }).click();
  await page.getByRole('menuitemradio', { name: /360p/ }).click();
  await expect.poll(() => page.locator('video').evaluate(video => new URL(video.src).searchParams.get('quality'))).toBe('360');
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.map(media => new URL(media.contentId).searchParams.get('quality')))).toEqual(['360']);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('menuitem', { name: /Quality/ }).click();
  await page.getByRole('menuitemradio', { name: /Auto/ }).click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.map(media => new URL(media.contentId).searchParams.get('quality')))).toEqual(['360', null]);
});

test.describe('Android live timeline', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('touch seeks inside the live window and the clock counts down to its moving end', async ({ page }) => {
    await fixtures(page, { premium: true });
    await page.addInitScript(agent => {
      Object.defineProperty(navigator, 'userAgent', { value: agent });
      Object.defineProperty(window, 'MediaSource', { value: undefined });
      Object.defineProperty(window, 'ManagedMediaSource', { value: undefined });
      window.liveWindow = [];
      window.bufferedRanges = [];
      let currentTime = 96;
      Object.defineProperties(HTMLMediaElement.prototype, {
        currentTime: { get: () => currentTime, set: value => { currentTime = value; } },
        seekable: { get: () => ({ length: window.liveWindow.length ? 1 : 0, start: () => window.liveWindow[0], end: () => window.liveWindow[1] }) },
        buffered: { get: () => ({ length: window.bufferedRanges.length, start: index => window.bufferedRanges[index][0], end: index => window.bufferedRanges[index][1] }) },
        duration: { get: () => Infinity },
      });
    }, androidAgent);
    await page.goto('https://ppstreams.test/directos');
    const slider = page.getByRole('slider', { name: 'Posición en el directo' });
    const timer = page.getByRole('timer');
    const video = page.locator('video');
    await expect(slider).toBeDisabled();
    await expect(timer).toHaveText('--:--');
    await page.evaluate(() => {
      const video = document.querySelector('video');
      video.currentTime = 98;
      video.dispatchEvent(new Event('timeupdate'));
    });
    await expect(timer).toHaveText('--:--');
    await page.evaluate(() => {
      window.liveWindow = [100, 140];
      document.querySelector('video').dispatchEvent(new Event('progress'));
    });
    await expect(slider).toBeEnabled();
    await expect(timer).toHaveText('-00:42');
    const box = await slider.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => video.evaluate(media => media.currentTime)).toBeCloseTo(120, 0);
    await expect(timer).toHaveText(/-00:(19|20)/);

    await page.evaluate(() => {
      window.liveWindow = [120, 160];
      document.querySelector('video').dispatchEvent(new Event('timeupdate'));
    });
    await expect(timer).toHaveText(/-00:(39|40)/);
    await page.touchscreen.tap(box.x + box.width * 0.75, box.y + box.height / 2);
    await expect.poll(() => video.evaluate(media => media.currentTime)).toBeGreaterThan(145);
    await expect.poll(() => video.evaluate(media => media.currentTime)).toBeLessThan(155);

    await video.evaluate(media => { media.currentTime = 156; media.dispatchEvent(new Event('timeupdate')); });
    await expect(timer).toHaveText('-00:04');
    await page.touchscreen.tap(box.x + box.width * 0.25, box.y + box.height / 2);
    await expect(timer).toHaveText(/-00:(29|30|31)/);
    await video.evaluate(media => { media.currentTime = 161; media.dispatchEvent(new Event('timeupdate')); });
    await expect(timer).toHaveText('00:00');

    await page.evaluate(() => {
      window.liveWindow = [];
      window.bufferedRanges = [[150, 159], [162, 170]];
      const video = document.querySelector('video');
      video.currentTime = 155;
      video.dispatchEvent(new Event('timeupdate'));
    });
    await expect(slider).toBeDisabled();
    await expect(timer).toHaveText('-00:04');

    await video.evaluate(media => { media.currentTime = 158; media.dispatchEvent(new Event('timeupdate')); });
    await expect(timer).toHaveText('-00:01');
    await video.evaluate(media => media.dispatchEvent(new Event('emptied')));
    await expect(timer).toHaveText('--:--');
  });
});

test('catalogue failures are visible and Retry loads the catalogue', async ({ page }) => {
  const errors = await fixtures(page, { libraryStatus: 503, authenticated: false });
  await page.goto('https://ppstreams.test/inicio');
  await expect(page.getByRole('alert')).toContainText('No se pudo cargar la biblioteca');
  await page.route('https://docs.google.com/**', route => route.fulfill({ contentType: 'text/csv', body: 'Título,Año,Idioma\nPelícula de prueba,2026,""' }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('heading', { name: 'Película de prueba' }).first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a full local cache does not hide the catalogue, and search does not refetch the entire library', async ({ page }) => {
  const errors = await fixtures(page, { cacheFull: true });
  let sheetRequests = 0;
  page.on('request', request => { if (request.url().includes('docs.google.com')) sheetRequests++; });
  await page.goto('https://ppstreams.test/inicio');
  await expect(page.getByRole('heading', { name: 'Película de prueba' }).first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByPlaceholder('Buscar películas...').first().fill('Película');
  await expect(page.getByText('Resultados de búsqueda', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Película de prueba' }).first()).toBeVisible();
  expect(sheetRequests).toBe(1);
  expect(errors).toEqual([]);
});

test('the first HLS manifest respects a temporary Retry-After before requesting a fresh list', async ({ page }) => {
  const errors = await fixtures(page, { premium: false, desktopHls: true });
  const calls = [];
  await page.route('https://ppstreams.test/api/stream/*/index.m3u8', async route => {
    calls.push(Date.now());
    if (calls.length === 1) return route.fulfill({ status: 503, headers: { 'Retry-After': '2' }, json: { error: 'Esperar.' } });
    return route.fulfill({ status: 502, json: { error: 'Fallo permanente de prueba.' } });
  });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.getByRole('status')).toContainText('Reconectando en 2 s.');
  await expect(page.getByRole('alert')).toContainText('Fallo permanente de prueba.');
  expect(calls).toHaveLength(2);
  expect(calls[1] - calls[0]).toBeGreaterThanOrEqual(1900);
  expect(errors).toEqual([]);
});

test('native temporary failure recovers automatically; a denial does not retry', async ({ page }) => {
  const errors = await fixtures(page, { premium: false });
  let calls = 0;
  await page.route('https://ppstreams.test/api/stream/*/index.m3u8', async route => {
    calls++;
    if (calls === 1) return route.fulfill({ status: 503, headers: { 'Retry-After': '1' }, json: { error: 'Esperar.' } });
    if (calls === 2) return route.fallback();
    return route.fulfill({ status: 403, json: { error: 'Rol no disponible.' } });
  });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.getByRole('button', { name: /Enviar a TV/ })).toBeVisible();
  expect(calls).toBe(2);
  await page.locator('select').selectOption({ index: 1 });
  await expect(page.getByRole('alert')).toContainText('Rol no disponible.');
  await expect(page.getByRole('link', { name: 'Verificar Rol de Discord' })).toBeVisible();
  expect(calls).toBe(3);
  expect(errors).toEqual([]);
});

test('Android paints discontinuous buffer ranges and unlocks when leaving fullscreen', async ({ page }, testInfo) => {
  const errors = await fixtures(page);
  await page.addInitScript(agent => {
    Object.defineProperty(navigator, 'userAgent', { value: agent });
    Object.defineProperty(window, 'MediaSource', { value: undefined });
    Object.defineProperty(window, 'ManagedMediaSource', { value: undefined });
    window.rotations = [];
    Object.defineProperty(screen, 'orientation', { value: {
      lock: async value => window.rotations.push(value), unlock: () => window.rotations.push('unlock'),
    } });
    const ranges = a => ({ length: a.length, start: i => a[i][0], end: i => a[i][1] });
    Object.defineProperties(HTMLMediaElement.prototype, {
      currentTime: { get: () => 110, set() {} },
      seekable: { get: () => ranges([[100, 140]]) },
      buffered: { get: () => ranges([[105, 112], [120, 132]]) },
    });
  }, androidAgent);
  await page.goto('https://ppstreams.test/directos');
  const spans = page.locator('.stream-live-buffer span');
  await expect(page.locator('.stream-live-buffer')).toBeVisible();
  await page.locator('.stream-player').screenshot({ path: testInfo.outputPath('android-buffer.png') });
  await expect(spans).toHaveCount(2);
  expect(await spans.evaluateAll(nodes => nodes.map(n => [n.style.left, n.style.width]))).toEqual([['12.5%', '17.5%'], ['50%', '30%']]);
  await page.evaluate(async () => {
    let current = document.querySelector('.stream-player');
    Object.defineProperty(document, 'fullscreenElement', { get: () => current, configurable: true });
    document.dispatchEvent(new Event('fullscreenchange'));
    await Promise.resolve();
    current = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });
  expect(await page.evaluate(() => window.rotations)).toEqual(['landscape', 'unlock']);
  expect(errors).toEqual([]);
});

test('Series has its own searchable catalogue, keyboard details and no media actions', async ({ page }) => {
  const errors = await fixtures(page);
  let rows = 0;
  let movies = 0;
  page.on('request', request => { if (request.url().includes('docs.google.com') || request.url().includes('/api/tmdb')) movies++; });
  await page.route('https://ppstreams.test/api/library?type=series', route => {
    rows++;
    return route.fulfill({ json: [
      { title: 'Estación de prueba', year: '2022', genre: 'Drama', quality: 'HD', language: 'ES' },
      { title: 'Estación de prueba', year: '2022', genre: 'Drama', quality: '4K', language: 'CA' },
      { title: 'Otra serie', year: '2023', genre: 'Comedia', quality: 'HD', language: 'GL' },
    ] });
  });
  await page.goto('https://ppstreams.test/series');
  const first = page.getByRole('button', { name: /Estación de prueba/ });
  await expect(first).toHaveCount(1);
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /Otra serie/ })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('HD · 4K');
  await expect(dialog).toContainText('ES · CA');
  await expect(dialog.locator('a,video')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await page.getByPlaceholder('Buscar series...').first().fill('estacion');
  await expect(page.getByRole('button', { name: /Otra serie/ })).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/series');
  expect(rows).toBe(1);
  expect(movies).toBe(0);
  await page.route('https://ppstreams.test/api/library?type=series', route => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Última copia disponible');
  await expect(first).toBeVisible();
  expect(errors).toEqual([]);
});

test('mobile Series distinguishes an empty tab from an unavailable one and offers retry', async ({ page }) => {
  const errors = await fixtures(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('https://ppstreams.test/api/library?type=series', route => route.fulfill({ status: 503 }));
  await page.goto('https://ppstreams.test/series');
  await expect(page.getByRole('alert')).toContainText('No se pudo actualizar');
  await page.route('https://ppstreams.test/api/library?type=series', route => route.fulfill({ json: [] }));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('status')).toContainText('Todavía no hay series');
  await page.getByRole('button', { name: 'Buscar series...' }).click();
  await expect(page.getByPlaceholder('Buscar series...').last()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a failed SDK can be retried without reloading the player', async ({ page }) => {
  const errors = await fixtures(page, { sdk: 'delayed' });
  await page.goto('https://ppstreams.test/directos');
  await expect(page.getByRole('button', { name: 'Buscando TV…' })).toBeDisabled();
  await page.locator('.stream-player').hover();
  await page.evaluate(() => window.__onGCastApiAvailable(false));
  const retry = page.getByRole('button', { name: 'Volver a buscar TV' });
  await expect(retry).toBeEnabled();
  await page.evaluate(() => window.__installCast());
  await retry.click();
  await page.getByRole('button', { name: /Enviar a TV/ }).click();
  await expect.poll(() => page.evaluate(() => window.__castMetrics.loads.length)).toBe(1);
  expect(errors).toEqual([]);
});

test('Películas remains navigable before metadata arrives, including keyboard details and Escape', async ({ page }) => {
  const errors = await fixtures(page);
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route('https://ppstreams.test/api/tmdb*', async route => {
    await waiting;
    await route.fulfill({ json: { genres: ['Drama'], rating: '8.0' } });
  });
  await page.goto('https://ppstreams.test/pelis');
  const card = page.locator('[data-card]').first();
  try {
    await expect(card).toContainText('Película de prueba');
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('v')).toMatch(/^movie-/);
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();
  } finally { release(); }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('changing one movie does not fetch metadata for unchanged rows', async ({ page }) => {
  const errors = await fixtures(page);
  let queries = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/tmdb') queries++; });
  let extra = '';
  await page.route('https://docs.google.com/**', route => route.fulfill({
    contentType: 'text/csv', body: 'Título,Año,Idioma,Calidad,Género\nIsla,2025,ES,HD,Drama' + extra,
  }));
  await page.goto('https://ppstreams.test/pelis');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('plex_library_full_cache_es'))?.complete)).toBe(true);
  expect(queries).toBe(1);
  extra = '\nPuerto,2024,ES,HD,Drama';
  await page.reload();
  await expect(page.locator('[data-card]')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('plex_library_full_cache_es'))?.items?.length)).toBe(2);
  expect(queries).toBe(2);
  expect(errors).toEqual([]);
});

test('missing route chunk leaves a recoverable fallback and the navigation intact', async ({ page }) => {
  await fixtures(page);
  await page.route('https://ppstreams.test/assets/Series-*.js', route => route.abort());
  await page.goto('https://ppstreams.test/series');
  await expect(page.getByRole('button', { name: 'Recargar página' })).toBeVisible();
  await page.getByRole('link', { name: 'Volver a Inicio' }).click();
  await expect(page.getByRole('heading', { name: 'Película de prueba' }).first()).toBeVisible();
});
