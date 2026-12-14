import { parseCSV } from './csv.js';

export function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// The key is independent of row position, UI language, image and provider data.
export function catalogId(kind, ...fields) {
  const text = JSON.stringify(fields.map(value => String(value ?? '').trim().toLowerCase().normalize('NFC')));
  let a = 0x811c9dc5;
  let b = 5381;
  for (const char of text) {
    const code = char.codePointAt(0);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b, 33) ^ code;
  }
  return kind + '-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

const fields = ['title', 'year', 'genre', 'quality', 'language'];
const aliases = [['titulo', 'title'], ['ano', 'year'], ['genero', 'generos', 'genre'], ['calidad', 'quality'], ['idioma', 'idiomas', 'language']];
function clean(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength || /(?:https?:\/\/|www\.|magnet:)/i.test(value)) return '';
  return value.trim().replace(/\s+/g, ' ');
}

// Only descriptive fields. Links and any unrecognised columns are never returned.
export function readSeriesRows(csv) {
  const rows = parseCSV(csv);
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const header = rows[i].map(normalizeText);
    const indexes = aliases.map(names => header.findIndex(name => names.includes(name)));
    if (indexes.some(index => index < 0)) continue;
    const records = [];
    for (const row of rows.slice(i + 1)) {
      const record = Object.fromEntries(fields.map((field, j) => [field, clean(row[indexes[j]], j === 1 ? 40 : 250)]));
      if (record.title && !aliases[0].includes(normalizeText(record.title))) records.push(record);
    }
    return records;
  }
  throw new Error('Faltan las cabeceras de Series.');
}

export function groupSeries(records) {
  if (!Array.isArray(records)) throw new Error('Datos de Series no válidos.');
  const grouped = new Map();
  for (const record of records) {
    const title = clean(record?.title, 250);
    if (!title) continue;
    const year = clean(record.year, 40);
    const id = catalogId('series', title, year);
    if (!grouped.has(id)) grouped.set(id, { id, title, year, genres: [], qualities: [], languages: [] });
    const item = grouped.get(id);
    for (const [field, key] of [['genre', 'genres'], ['quality', 'qualities'], ['language', 'languages']]) {
      const text = clean(record[field], 250);
      for (const part of text.split(/[,;|]/).map(s => s.trim()).filter(Boolean)) {
        if (!item[key].includes(part)) item[key].push(part);
      }
    }
  }
  return [...grouped.values()];
}

export function readMovieRows(csv) {
  const rows = parseCSV(csv);
  const index = rows.findIndex(row => row.some(cell => aliases[0].includes(normalizeText(cell))));
  if (index < 0) throw new Error('No se encuentra la columna de títulos en la biblioteca.');
  const header = rows[index].map(normalizeText);
  const find = names => names.map(name => header.indexOf(name)).find(n => n >= 0) ?? -1;
  const title = find(aliases[0]);
  const year = find(aliases[1]);
  const language = find([...aliases[4], 'lenguaje']);
  const quality = find(aliases[3]);
  const genre = find(aliases[2]);
  const link = find(['lnkf', 'link final', 'url final', 'descarga', 'enlace']);
  const seen = new Map();
  return rows.slice(index + 1).flatMap(row => {
    const name = row[title]?.trim();
    if (!name) return [];
    const record = {
      title: name, year: row[year]?.trim() || '?', quality: row[quality]?.trim() || '',
      language: row[language]?.trim() || 'N/A', genre: row[genre]?.trim() || '', link: '#',
    };
    const raw = row[link]?.trim();
    if (raw) {
      try {
        const url = new URL(raw.startsWith('www.') ? 'https://' + raw : raw);
        if (url.protocol === 'https:' && !url.username && !url.password) record.link = url.href;
      } catch { /* Do not fall back to unrelated cells. */ }
    }
    const key = catalogId('movie', name, record.year, record.quality, record.language);
    const count = (seen.get(key) || 0) + 1;
    seen.set(key, count);
    record.id = count === 1 ? key : key + '-' + count;
    return [record];
  });
}
