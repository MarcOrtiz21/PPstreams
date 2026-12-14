import { readMovieRows } from '../shared/catalog.js';
import { onRequest as metadata } from '../functions/api/tmdb.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../shared/csv.js';

test('CSV supports empty quoted cells, commas, escaped quotes and embedded newlines', () => {
  assert.deepEqual(parseCSV('"Título","Año","Idioma"\r\n"Una, película","","es"\r\n"Dice ""hola""\nsegunda línea",2026,'), [
    ['Título', 'Año', 'Idioma'], ['Una, película', '', 'es'], ['Dice "hola"\nsegunda línea', '2026', ''],
  ]);
  assert.deepEqual(parseCSV('a,b,'), [['a', 'b', '']]);
  assert.deepEqual(parseCSV(''), []);
  assert.throws(() => parseCSV('"unfinished'), /sin cerrar/);
});

test('movie IDs survive row insertions and unrelated cells never become links', () => {
  const columns = 'Título,Año,Idioma,Calidad,Género,Notas\n';
  const movie = 'Mapa,2021,CA,HD,Drama,https://example.invalid/info';
  const [first] = readMovieRows(columns + movie);
  const [, next] = readMovieRows(columns + 'Cala,2020,ES,4K,Acción,\n' + movie);
  assert.equal(first.id, next.id);
  assert.equal(first.link, '#');
  assert.equal(first.genre, 'Drama');
});

test('metadata upstream 429 is never cached as a successful empty movie', async t => {
  const original = globalThis.caches;
  t.after(() => { if (!original) delete globalThis.caches; else globalThis.caches = original; });
  let saves = 0;
  let requests = 0;
  globalThis.caches = { default: { match: async () => null, put: async () => { saves++; } } };
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return Response.json({}, { status: 429, headers: { 'Retry-After': '8' } });
  });
  const result = await metadata({ request: new Request('https://ppstreams.test/api/tmdb?title=Demo&year=2020'),
    env: { TMDB_API_KEY: 'test-fixture' }, waitUntil() {} });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(result.headers.get('Retry-After'), '8');
  assert.equal(saves, 0);
  assert.equal(requests, 1);
});
