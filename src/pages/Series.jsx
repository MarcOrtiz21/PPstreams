import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Tv, X } from 'lucide-react';
import { UI_TRANSLATIONS } from '../config';
import { groupSeries, normalizeText } from '../../shared/catalog';
import { loadSeries } from '../lib/catalogSource';
import { seriesText } from '../lib/seriesText';
import { moveCardFocus } from '../lib/cardNavigation';

function getSaved(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Number.isFinite(saved?.savedAt) && Array.isArray(saved?.items) && saved.items.every(item =>
      typeof item?.id === 'string' && typeof item.title === 'string' && typeof item.year === 'string' &&
      [item.genres, item.qualities, item.languages].every(list => Array.isArray(list) && list.every(v => typeof v === 'string')))) return saved;
  } catch { /* Optional offline copy. */ }
  return null;
}

function ShowCard({ item, onOpen }) {
  const hue = [...item.id].reduce((n, c) => (n * 17 + c.charCodeAt(0)) % 360, 0);
  return (
    <button type="button" data-card onClick={onOpen} className="group min-w-0 text-left rounded-xl">
      <span className="relative flex aspect-[16/10] flex-col justify-between overflow-hidden rounded-xl border border-white/10 p-4 transition group-hover:border-[#e5a00d]"
        style={{ background: 'linear-gradient(130deg,hsl(' + hue + ' 38% 26%),#15151b)' }}>
        <span aria-hidden="true" className="absolute -bottom-6 -right-1 select-none text-[7rem] font-black leading-none text-white/10">{item.title[0]}</span>
        <span className="flex items-center justify-between gap-2 text-xs font-semibold text-white/90">
          <Tv size={18}/><span>{item.qualities.join(' · ')}</span>
        </span>
        <span className="relative line-clamp-2 text-base font-bold leading-tight text-white sm:text-lg">{item.title}</span>
      </span>
      <span className="mt-2 flex items-center justify-between gap-2 text-sm text-gray-300">
        <span className="truncate">{[item.year, item.genres.join(' · ')].filter(Boolean).join(' · ') || '—'}</span>
        <ChevronRight className="shrink-0 text-[#e5a00d]" size={17} aria-hidden="true"/>
      </span>
    </button>
  );
}

function SeriesDetails({ item, onDismiss, tr, t }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="series-title" onCancel={e => { e.preventDefault(); onDismiss(); }}
      onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}
      className="m-auto w-[min(90vw,34rem)] max-h-[85dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#1a1a1c] p-0 text-white shadow-2xl backdrop:bg-black/85">
      <div className="p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <p className="flex gap-2 items-center text-sm font-bold text-[#e5a00d]"><Tv size={18}/>{tr.detail}</p>
          <button type="button" aria-label={tr.close} className="rounded-full bg-white/10 p-2 hover:bg-white/20" onClick={onDismiss}><X size={20}/></button>
        </div>
        <h2 id="series-title" className="mt-4 break-words text-3xl font-extrabold">{item.title}</h2>
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm sm:text-base">
          {[[t.año, item.year], [tr.genre, item.genres.join(', ')], [t.calidad, item.qualities.join(' · ')], [t.idiomas, item.languages.join(' · ')]]
            .map(([label, value]) => <div key={label} className="contents"><dt className="text-gray-400">{label}</dt><dd className="break-words font-semibold">{value || '—'}</dd></div>)}
        </dl>
      </div>
    </dialog>
  );
}

export default function Series({ appLang }) {
  const tr = seriesText[appLang] || seriesText.es;
  const t = UI_TRANSLATIONS[appLang] || UI_TRANSLATIONS.es;
  const cacheKey = (import.meta.env.MODE === 'offline-demo' ? 'ppstreams.demo.series.v1.' : 'ppstreams.series.v1.') + appLang;
  const [snapshot, setSnapshot] = useState(() => getSaved(cacheKey));
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const [params, setParams] = useSearchParams();
  const query = normalizeText(params.get('q'));
  const genre = params.get('genre') || '';
  const sort = params.get('sort') || 'az';
  const selected = params.get('v');
  const pageSize = 48;
  const limit = Math.max(pageSize, Number(params.get('limit')) || pageSize);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let active = true;
    loadSeries(controller.signal).then(data => {
      if (!active) return;
      const next = { items: groupSeries(data), savedAt: Date.now() };
      setSnapshot(next);
      setStatus('ready');
      try { localStorage.setItem(cacheKey, JSON.stringify(next)); } catch { /* Rendering does not depend on disk. */ }
    }).catch(() => { if (active) setStatus('error'); }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [cacheKey, attempt]);

  const items = snapshot?.items;
  const selectedItem = items?.find(item => item.id === selected);
  const genres = useMemo(() => [...new Set((items || []).flatMap(item => item.genres))].sort(), [items]);
  const result = useMemo(() => (items || []).filter(item =>
    (!genre || item.genres.includes(genre)) &&
    (!query || normalizeText([item.title, item.year, ...item.genres, ...item.languages].join(' ')).includes(query)))
    .sort((a, b) => (sort === 'recent' && ((parseInt(b.year) || 0) - (parseInt(a.year) || 0))) ||
      a.title.localeCompare(b.title, appLang, { numeric: true })), [items, genre, query, sort, appLang]);
  const change = (key, value, replace = true) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key === 'genre' || key === 'sort') next.delete('limit');
    setParams(next, { replace });
  };

  return (
    <main className="mx-auto max-w-[1800px] px-4 pt-36 md:px-12 lg:pt-28">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="flex items-baseline gap-3 text-3xl font-extrabold text-white sm:text-4xl">{tr.title}
          {items && <span className="text-lg font-medium text-gray-400">{result.length}</span>}
        </h1>
        <div className="flex flex-wrap gap-2">
          <select aria-label={tr.genre} value={genre} onChange={e => change('genre', e.target.value)} className="max-w-[72vw] rounded-lg border border-white/15 bg-neutral-900 p-3 text-sm">
            <option value="">{tr.all}</option>
            {genres.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
          <select aria-label={tr.sort} value={sort} onChange={e => change('sort', e.target.value)} className="rounded-lg border border-white/15 bg-neutral-900 p-3 text-sm">
            <option value="az">{tr.alpha}</option><option value="recent">{tr.recent}</option>
          </select>
        </div>
      </div>
      {status === 'loading' && <p role="status" className="mb-5 text-gray-300">{tr.loading}</p>}
      {status === 'error' && <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/40 p-4">
        <span>{tr.error} {snapshot && tr.saved + ': ' + new Date(snapshot.savedAt).toLocaleString(appLang)}</span>
        <button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1); }} className="rounded-lg bg-[#e5a00d] px-4 py-2 font-bold text-black">{tr.retry}</button>
      </div>}
      {items && !result.length && <div role="status" className="py-16 text-center text-gray-300">
        {items.length ? tr.none : tr.empty}
        {Boolean(items.length) && <button className="ml-4 text-[#e5a00d] underline" onClick={() => setParams({}, { replace: true })}>{tr.clear}</button>}
      </div>}
      {items && selected && !selectedItem && status === 'ready' && <p role="status">{tr.unavailable}</p>}
      <div onKeyDown={moveCardFocus} className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:gap-x-5 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {result.slice(0, limit).map(item => <ShowCard key={item.id} item={item} onOpen={() => change('v', item.id, false)}/>)}
      </div>
      {result.length > limit && <button className="mx-auto mt-8 block rounded-full bg-neutral-800 px-6 py-3" onClick={() => change('limit', limit + pageSize)}>{t.cargar_mas}</button>}
      {selectedItem && <SeriesDetails item={selectedItem} tr={tr} t={t} onDismiss={() => change('v', null)}/>}
    </main>
  );
}
