// Per incident, not per mount. A single playing event or a seek is not proof of recovery.
export function createRecoveryBudget() {
  let total = 0;
  let media = 0;
  let stableSince;
  let lastTime;
  let lastTick;
  return {
    progress(position, now = performance.now()) {
      if (!Number.isFinite(position)) return;
      const continuous = lastTick !== undefined && now > lastTick && now - lastTick < 5000 &&
        position > lastTime && position - lastTime < 5;
      if (!continuous) stableSince = now;
      lastTick = now;
      lastTime = position;
      if (now - stableSince >= 20000) { total = 0; media = 0; }
    },
    next(kind, retryAfter = 0) {
      lastTick = undefined;
      if (total >= 3 || (kind === 'media' && media >= 1)) return null;
      const delay = Math.max(retryAfter || 0, kind === 'media' ? 0 : 1000 * (2 ** total));
      // Do not turn a long server-side cooldown into a retry storm.
      if (delay > 45000) return null;
      total++;
      if (kind === 'media') media++;
      return delay;
    },
  };
}

export const isTransient = status => [408, 429, 503, 504].includes(status);

export function retryAfterMs(value, now = Date.now()) {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const raw = value.trim();
  if (/^\d+$/.test(raw)) return Number(raw) * 1000;
  const when = Date.parse(raw);
  return Number.isFinite(when) ? Math.max(0, when - now) : 0;
}

export function delayWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

// Never replay an ambiguous POST on a connection failure, only a confirmed temporary response.
export async function retryTemporary(operation, signal, onDelay) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      if (!isTransient(error.status) || attempt >= 2) throw error;
      const delay = Math.max(error.retryAfter || 0, 1000 * (2 ** attempt));
      if (delay > 45000) throw error;
      onDelay?.(delay);
      await delayWithSignal(delay, signal);
    }
  }
}

// For API responses, delegate timing and denial handling to one place. hls.js's
// standard network retries do not read our Retry-After header.
export function liveLoadPolicies(defaults) {
  function shouldRetry(_config, _count, timedOut, response, recommended) {
    const code = response?.code;
    if (!timedOut && (isTransient(code) || [401, 403, 502].includes(code))) return false;
    return recommended;
  }
  return Object.fromEntries(['manifestLoadPolicy', 'playlistLoadPolicy', 'fragLoadPolicy'].map(key => {
    const policy = defaults[key].default;
    return [key, { default: { ...policy, errorRetry: { ...policy.errorRetry, shouldRetry } } }];
  }));
}
