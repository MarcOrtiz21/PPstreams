import { SHEET_ID } from '../config';
export { fetchTMDB } from '../utils';

export async function loadSeries(signal) {
  const response = await fetch('/api/library?type=series', { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error('No se pudo actualizar Series.');
  return response.json();
}

export async function loadMovies(signal) {
  const url = new URL('https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq');
  url.searchParams.set('tqx', 'out:csv');
  url.searchParams.set('sheet', 'Listado Películas');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.throwIfAborted();
  const timer = setTimeout(cancel, 12000);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const response = await fetch(url.href, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('No se pudo cargar la biblioteca. Comprueba tu conexión.');
    return await response.text();
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}
