import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryBudget, isTransient, retryAfterMs, retryTemporary } from '../src/lib/liveRecovery.js';
import { watchFullscreenOrientation } from '../src/lib/fullscreenOrientation.js';
import { bufferedSpans } from '../src/lib/liveTimeline.js';
import { readLiveSession } from '../src/lib/live.js';

test('recovery is bounded per incident; only continuous playback resets the allowance', () => {
  const b = createRecoveryBudget();
  assert.equal(b.next('network', 15000), 15000);
  assert.equal(b.next('network'), 2000);
  assert.equal(b.next('network'), 4000);
  assert.equal(b.next('network'), null);
  b.progress(0, 0);
  b.progress(100, 1000);
  b.progress(150, 30000);
  assert.equal(b.next('network'), null);
  for (let second = 0; second <= 20; second++) b.progress(150 + second, 31000 + second * 1000);
  assert.equal(b.next('network'), 1000);
  assert.equal(b.next('media'), 0);
  assert.equal(b.next('media'), null);
  assert.equal(b.next('network', 60000), null);
});

test('server retry dates, cancellation and permanent errors are respected', async () => {
  assert.equal(retryAfterMs('15'), 15000);
  assert.equal(retryAfterMs(new Date(30000).toUTCString(), 5000), 25000);
  assert.equal(retryAfterMs(null), 0);
  for (const status of [401, 403, 404, 502]) {
    assert.equal(isTransient(status), false);
    let attempts = 0;
    await assert.rejects(retryTemporary(async () => { attempts++; throw Object.assign(new Error('denied'), { status }); }), /denied/);
    assert.equal(attempts, 1);
  }
  const controller = new AbortController();
  let requests = 0;
  await assert.rejects(retryTemporary(async () => {
    requests++; throw Object.assign(new Error('wait'), { status: 503, retryAfter: 15000 });
  }, controller.signal, delay => { assert.equal(delay, 15000); controller.abort(); }), { name: 'AbortError' });
  assert.equal(requests, 1);
});

test('buffer drawing clips to the seekable window and never bridges missing intervals', () => {
  const input = [[50, 80], [95, 110], [120, 130], [135, 155]];
  const ranges = { length: input.length, start: i => input[i][0], end: i => input[i][1] };
  assert.deepEqual(bufferedSpans(ranges, { start: 100, end: 140 }), [[0, 25], [50, 25], [87.5, 12.5]]);
  assert.deepEqual(bufferedSpans(ranges, null), []);
});

test('rotation is scoped to the current player, optional, and released on exit or unmount', async () => {
  const doc = new EventTarget();
  const root = { contains: () => false };
  const control = new AbortController();
  const actions = [];
  const orientation = { lock: async value => actions.push(value), unlock: () => actions.push('unlock') };
  watchFullscreenOrientation(root, control.signal, doc, orientation);
  const change = async element => { doc.fullscreenElement = element; doc.dispatchEvent(new Event('fullscreenchange')); await Promise.resolve(); };
  await change({});
  await change(root);
  await change(root);
  await change(null);
  await change(root);
  control.abort();
  await change(root);
  assert.deepEqual(actions, ['landscape', 'unlock', 'landscape', 'unlock']);
});

test('a late orientation grant is released if the user already left', async () => {
  const doc = new EventTarget();
  const root = { contains: () => false };
  const control = new AbortController();
  let resolve;
  let unlocked = 0;
  watchFullscreenOrientation(root, control.signal, doc, {
    lock: () => new Promise(done => { resolve = done; }), unlock: () => unlocked++,
  });
  doc.fullscreenElement = root;
  doc.dispatchEvent(new Event('fullscreenchange'));
  control.abort();
  resolve();
  await Promise.resolve();
  assert.equal(unlocked, 1);
});

test('a 200 HTML fallback is not interpreted as a live session', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html></html>'));
  await assert.rejects(readLiveSession(), /Respuesta inesperada/);
});
