import test from 'node:test';
import assert from 'node:assert/strict';
import { readSeriesRows, groupSeries, catalogId } from '../shared/catalog.js';
import { onRequest } from '../functions/api/library.js';

const sample = [
  ',,,,,,,,',
  ',Título,Año,Género,Calidad,Idioma,Enlace,,LNKF',
  ',La estación,2026,Drama,1080p,ES,DO_NOT_PUBLISH,,DO_NOT_PUBLISH',
  ',La estación,2026,Misterio,4K,CA,DO_NOT_PUBLISH,,DO_NOT_PUBLISH',
  ',La estación,1998,Comedia,DVD,ES,,,',
  ',,2020,Acción,4K,ES,,,',
].join('\n');

test('Series reads row 2, groups actual variants, and discloses no media or inferred episodes', () => {
  const rows = readSeriesRows(sample);
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /DO_NOT_PUBLISH|episod|season|link/);
  const items = groupSeries(rows);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].qualities, ['1080p', '4K']);
  assert.deepEqual(items[0].genres, ['Drama', 'Misterio']);
  assert.deepEqual(items[0].languages, ['ES', 'CA']);
  assert.equal(groupSeries(rows.toReversed())[1].id, items[0].id);
  assert.notEqual(items[0].id, catalogId('movie', 'La estación', '2026'));
  assert.notEqual(items[0].id, items[1].id);
});

test('missing headers fail instead of mixing up sources; an empty catalogue is distinct', () => {
  assert.throws(() => readSeriesRows('Título,Año\nA,2020'), /cabeceras/);
  assert.deepEqual(readSeriesRows('Título,Año,Género,Calidad,Idioma\n'), []);
  assert.equal(readSeriesRows('Idioma,Calidad,Género,Año,Título\nES,HD,Drama,2022,Ficción')[0].title, 'Ficción');
});

test('library selects only descriptive Series columns and never caches failures', async t => {
  const original = globalThis.caches;
  t.after(() => { if (!original) delete globalThis.caches; else globalThis.caches = original; });
  let saves = 0;
  globalThis.caches = { default: { match: async () => null, put: async () => { saves++; } } };
  let online = true;
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    assert.equal(url.searchParams.get('sheet'), 'Listado Series');
    assert.equal(url.searchParams.get('range'), 'B2:F');
    assert.equal(url.searchParams.get('headers'), '1');
    const range = ['"Título","Año","Género","Calidad","Idioma"',
      '"La estación","2026","Drama","1080p","ES"',
      '"La estación","2026","Misterio","4K","CA"'].join('\r\n');
    return online ? new Response(range) : new Response('', { status: 503 });
  });
  const call = () => onRequest({ request: new Request('https://ppstreams.test/api/library?type=series'), waitUntil() {} });
  const ok = await call();
  assert.equal(ok.status, 200);
  const records = await ok.json();
  assert.equal(records.length, 2);
  assert.deepEqual(records[0], {title:'La estación', year:'2026', genre:'Drama', quality:'1080p', language:'ES'});
  assert.equal(groupSeries(records).length, 1);
  online = false;
  const fail = await call();
  assert.equal(fail.status, 503);
  assert.equal(fail.headers.get('Cache-Control'), 'no-store');
  assert.equal(saves, 1);
});
