import { readMovieRows, readSeriesRows } from '../../shared/catalog.js';

export async function onRequest(context) {
    const SHEET_ID = "104RB6GK9_m_nzIakTU3MJLaDJPwt9fYmfHF3ikyixFE";
    const input = new URL(context.request.url);
    const series = input.searchParams.get('type') === 'series';
    const cache = caches.default;
    const cacheKey = new Request(context.request.url);

    let response = await cache.match(cacheKey);
    if (response) {
        return response;
    }

    try {
        const url = new URL('https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq');
        url.searchParams.set('tqx', 'out:csv');
        url.searchParams.set('sheet', series ? 'Listado Series' : 'Listado Películas');
        if (series) {
            // The series sheet starts on row 2. B:F is descriptive only.
            url.searchParams.set('range', 'B2:F');
            // Row 2 is the header of B2:F, not data. Keep its labels even when years are numeric.
            url.searchParams.set('headers', '1');
        }
        const res = await fetch(url.href, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error("Fallo en la conexión con el origen de datos.");

        const csvText = await res.text();

        if (series) {
            const rows = readSeriesRows(csvText);
            const result = Response.json(rows, { headers: {
                'Cache-Control': 'public, max-age=120, s-maxage=300',
                'X-Content-Type-Options': 'nosniff',
            } });
            context.waitUntil(cache.put(cacheKey, result.clone()));
            return result;
        }

        const items = readMovieRows(csvText).map(({ title, year, quality, language, link }) => ({
            title, year, quality, language, link,
        }));

        const jsonResponse = new Response(JSON.stringify(items), {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "public, max-age=3600, s-maxage=3600"
            }
        });

        context.waitUntil(cache.put(cacheKey, jsonResponse.clone()));
        return jsonResponse;

    } catch (error) {
        if (series) return Response.json({ error: 'No se pudo actualizar Series.' }, {
            status: 503, headers: { 'Cache-Control': 'no-store' },
        });
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
    }
}