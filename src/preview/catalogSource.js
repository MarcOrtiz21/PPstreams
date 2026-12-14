// All records and artwork are invented here. No server, third-party API or downloads.
const films = [
  ['Puerto de ámbar', 'Aventura', 33], ['Ecos de la vía', 'Misterio', 221],
  ['Siete mareas', 'Aventura', 184], ['Isla de papel', 'Drama', 349],
  ['El faro del bosque', 'Misterio', 156], ['El otro jueves', 'Comedia', 291],
  ['Puente de luz', 'Drama', 28], ['Bajo la calima', 'Misterio', 260],
  ['Los mapas de Ada', 'Aventura', 194], ['Hasta la nieve', 'Drama', 222],
];

export async function loadMovies() {
  return ['Título,Año,Idioma,Calidad,Género', ...films.map(([title, genre], i) =>
    [title, 2026 - i % 4, i % 2 ? 'CA' : 'ES', i % 3 ? 'HD' : '4K', genre].join(','))].join('\n');
}

function artwork(hue, wide) {
  const size = wide ? '1200 620' : '480 720';
  const x = wide ? 890 : 240;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}">
    <defs><linearGradient id="sky" x2="0.3" y2="1"><stop stop-color="hsl(${hue},50%,15%)"/><stop offset="1" stop-color="hsl(${hue},78%,63%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>
    <circle cx="${x}" cy="238" r="118" fill="#ffda91"/>
    <path d="M0 460 180 260 360 420 710 280 930 422 1200 230V740H0Z" fill="#171833" opacity=".66"/>
    <path d="M0 390 260 535 560 375 810 510 1200 360V740H0Z" fill="#101321" opacity=".9"/>
    <path d="M0 540Q500 460 1200 570V740H0Z" fill="#0c101b"/>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export async function fetchTMDB(title, year) {
  const [, genre, hue] = films.find(row => row[0] === title);
  return { tmdbTitle: title, year, genres: [genre], poster: artwork(hue, false), backdrop: artwork(hue, true),
    overview: 'Una historia ficticia de ' + genre.toLowerCase() + ' para explorar la biblioteca. Ilustración de muestra, sin contenido real.',
    rating: '8.' + (hue % 10) };
}

export async function loadSeries() {
  return [
    ['La estación del norte', '2025', 'Drama', '4K', 'ES'],
    ['La estación del norte', '2025', 'Drama', 'HD', 'CA'],
    ['Taller de órbitas', '2026', 'Ciencia ficción', 'HD', 'ES'],
    ['Gente de la cala', '2024', 'Comedia', 'HD', 'GL'],
    ['Las horas de cobre', '2023', 'Misterio', '4K', 'ES'],
    ['Bajo el puente', '2026', 'Drama', 'HD', 'EU'],
    ['El último tranvía', '2021', 'Drama', '4K', 'CA'],
    ['Los cinco mapas', '2026', 'Aventura', 'HD', 'ES'],
    ['Ruta de sal', '2023', 'Aventura', 'HD', 'ES'],
  ].map(([title, year, genre, quality, language]) => ({ title, year, genre, quality, language }));
}
