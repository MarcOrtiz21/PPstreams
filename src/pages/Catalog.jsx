import React, { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Film, Info, Grid, List as ListIcon, Filter, Monitor, Globe, Calendar, ArrowDownWideNarrow, X, AlertTriangle, Layers, Star, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { UI_TRANSLATIONS, CACHE_VERSION, CACHE_TTL } from '../config';
import { loadMovies, fetchTMDB } from '../lib/catalogSource';
import { readMovieRows, normalizeText } from '../../shared/catalog';
import { cardAction, moveCardFocus } from '../lib/cardNavigation';
import { formatVideoQuality, translateLangs, shuffleArray } from '../utils';
import MovieRow from '../components/MovieRow';
import LazyImage from '../components/LazyImage';

// Generador de firmas para la Sincronización Inteligente del Excel
const getHash = (str) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
    }
    return hash;
};

function MovieDialog({ children, title, onClose }) {
  const ref = React.useRef(null);
  React.useLayoutEffect(() => {
    const opener = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}
      className="fixed inset-0 m-0 open:flex h-[100dvh] w-full max-w-none max-h-none items-center justify-center bg-black/95 p-0 text-gray-200 backdrop-blur-xl md:p-8">
      {children}
    </dialog>
  );
}

export default function Catalog({ appLang, category }) {
  const isLibrary = category === 'pelis';
  const [searchParams, setSearchParams] = useSearchParams();
  const t = UI_TRANSLATIONS[appLang] || UI_TRANSLATIONS['es'];

  const searchQuery = searchParams.get('q') || "";
  const paramV = searchParams.get('v');
  const isRefresh = searchParams.get('refresh') === 'true';

  const [items, setItems] = useState([]);
  const [sagas, setSagas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [heroItem, setHeroItem] = useState(null);
  
  const selectedItem = useMemo(() => items.find(item => item.id === paramV) || sagas.find(saga => saga.id === paramV) || null, [paramV, items, sagas]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  
  const [viewMode, setViewMode] = useState('grid');
  const [pagination, setPagination] = useState({ key: '', count: 100 });
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [sortBy, setSortBy] = useState('default');
  const [filterGenres, setFilterGenres] = useState([]);
  const [filterQualities, setFilterQualities] = useState([]);
  const [filterLanguages, setFilterLanguages] = useState([]);
  const [filterYears, setFilterYears] = useState([]);
  const displayKey = JSON.stringify([selectedCategory?.title, searchQuery, sortBy, filterGenres, filterQualities, filterLanguages, filterYears]);
  const visibleCount = pagination.key === displayKey ? pagination.count : 100;
  const finishRefresh = useEffectEvent(() => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('refresh');
      return next;
    }, { replace: true });
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const loadContent = async () => {
      let cachedData = null;
      setLoading(true);
      setError(null);
      try {
        const cacheKeyName = import.meta.env.MODE === 'offline-demo'
          ? 'ppstreams.demo.movies.' + appLang
          : 'plex_library_full_cache_' + appLang;
        const version = CACHE_VERSION + '_stable_1';
        try {
          const snapshot = JSON.parse(localStorage.getItem(cacheKeyName));
          if (snapshot?.version === version && Array.isArray(snapshot.items) && Array.isArray(snapshot.sagas)
            && snapshot.items.every(item => typeof item?.title === 'string' && Array.isArray(item.genres))) {
            cachedData = snapshot;
            if (snapshot.items.length) {
              setItems(snapshot.items);
              setSagas(snapshot.sagas);
              setHeroItem(snapshot.items[0]);
              setLoading(false);
            }
          }
        } catch { /* Optional, recoverable cache. */ }

        const csvText = await loadMovies(controller.signal);
        if (!active) return;
        const currentHash = getHash(csvText);
        if (cachedData?.items.length && cachedData.hash === currentHash && cachedData.complete &&
            Date.now() - cachedData.timestamp < CACHE_TTL && !isRefresh) return;

        const rows = readMovieRows(csvText);
        const previous = new Map(cachedData?.items.map(item => [item.id, item]));
        const enriched = rows.map(row => {
          const last = previous.get(row.id);
          return {
            id: row.id, isSaga: false, title: row.title, displayTitle: last?.displayTitle || row.title,
            year: last?.year || row.year, description: last?.description || t.sin_descripcion,
            image: last?.image || import.meta.env.BASE_URL + 'poster-placeholder.svg', backdrop: last?.backdrop || null,
            videoQuality: formatVideoQuality(row.quality), language: translateLangs(row.language),
            link: row.link, genres: row.genre ? row.genre.split(/[,;|]/).map(g => g.trim()).filter(Boolean) : last?.genres || ['Otros'],
            collection: last?.collection || null, rating: last?.rating || 'N/A',
            metadataAt: last?.metadataAt || 0,
          };
        });
        // The text catalogue is usable even if the metadata provider is slow.
        setItems([...enriched]);
        setSagas([]);
        setHeroItem(enriched[0] || null);
        setLoading(false);
        const queue = rows.map((row, i) => ({ row, i }))
          .filter(({ i }) => isRefresh || Date.now() - enriched[i].metadataAt >= CACHE_TTL);
        let complete = true;
        for (let offset = 0; offset < queue.length; offset += 10) {
          const batch = queue.slice(offset, offset + 10);
          const results = await Promise.all(batch.map(async ({ row, i }) => {
            const tmdb = await fetchTMDB(row.title, row.year, appLang, isRefresh, 1, controller.signal);
            if (!tmdb) return false;
            const item = enriched[i];
            enriched[i] = { ...item,
              displayTitle: tmdb.tmdbTitle || item.displayTitle, year: tmdb.year || item.year,
              description: tmdb.overview || item.description, image: tmdb.poster || item.image,
              backdrop: tmdb.backdrop || tmdb.poster || item.backdrop, rating: tmdb.rating || item.rating,
              genres: tmdb.genres?.length ? tmdb.genres : item.genres,
              collection: tmdb.collection || item.collection, metadataAt: Date.now(),
            };
            return true;
          }));
          if (!active) return;
          if (!results.every(Boolean)) complete = false;
          if (offset === 0) {
            setItems([...enriched]);
            setHeroItem(enriched[0] || null);
          }
          if (!results.some(Boolean)) break; // An outage should not fan out across the rest of the sheet.
        }

        const sagaMap = new Map();
        enriched.forEach(item => {
            if (item.collection) {
                if (!sagaMap.has(item.collection.id)) {
                    sagaMap.set(item.collection.id, {
                        isSaga: true,
                        id: `saga-${item.collection.id}`,
                        title: item.collection.name,
                        displayTitle: item.collection.name,
                        image: item.collection.poster || item.image,
                        backdrop: item.collection.backdrop || item.backdrop,
                        movies: [],
                        genres: item.genres 
                    });
                }
                sagaMap.get(item.collection.id).movies.push(item);
            }
        });
        
        const sagasArray = Array.from(sagaMap.values());
        sagasArray.forEach(saga => saga.movies.sort((a, b) => parseInt(a.year || 0) - parseInt(b.year || 0)));

        setItems(enriched);
        setSagas(sagasArray);
        
        const featured = enriched.find(item => parseFloat(item.rating) > 7) || enriched[0];
        setHeroItem(featured || null);

        setLoading(false);

        // Guardamos la nueva caché, incluyendo el HASH para compararlo en el futuro
        try { localStorage.setItem(cacheKeyName, JSON.stringify({
            version, complete,
            timestamp: Date.now(), 
            hash: currentHash,
            items: enriched, 
            sagas: sagasArray
        })); } catch { /* A full cache must not hide a loaded catalogue. */ }
        
        if (isRefresh) {
            finishRefresh();
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (cachedData?.items?.length) {
          setItems(cachedData.items);
          setSagas(cachedData.sagas || []);
          setHeroItem(cachedData.items[0]);
        }
        setError(err.message);
        setLoading(false);
      }
    };

    loadContent();
    return () => { active = false; controller.abort(); };
  }, [appLang, isRefresh, t.sin_descripcion, reloadAttempt]);

  const openModal = (item) => {
      if (!item) return;
      const next = new URLSearchParams(searchParams);
      next.set('v', item.id);
      setSearchParams(next, { replace: Boolean(paramV) });
  };

  const closeModal = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('v');
      setSearchParams(next, { replace: true });
  };

  const categoriesData = useMemo(() => {
    if (isLibrary || searchQuery || items.length === 0) return [];
    
    let cats = [];
    cats.push({ title: t.recomendados, items: shuffleArray([...items]), icon: <Star size={22}/> });

    const topRated = [...items]
        .filter(i => i.rating && i.rating !== 'N/A')
        .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
        
    cats.push({ title: t.mejor_valoradas, items: topRated, icon: null });

    const currentYear = new Date().getFullYear();
    const recentReleases = [...items].filter(i => parseInt(i.year) === currentYear || parseInt(i.year) === currentYear - 1).sort((a, b) => parseInt(b.year) - parseInt(a.year));
    if (recentReleases.length > 0) {
        cats.push({ title: t.ultimos, items: recentReleases, icon: <Film size={22}/> });
    }

    // Unificación de la categoría Sagas (Se elimina la ambigüedad)
    if (sagas.length > 0) {
        cats.push({ title: "Sagas y Colecciones", items: shuffleArray([...sagas]), icon: <Layers size={22}/> });
    }

    // Filtro para eliminar la etiqueta genérica "Saga" o "Sagas" y evitar la fila duplicada
    const allGenres = [...new Set(items.flatMap(i => i.genres))]
        .filter(g => g && g.toLowerCase() !== 'saga' && g.toLowerCase() !== 'sagas')
        .sort();
        
    let genreCats = [];
    allGenres.forEach(g => {
      const filtered = items.filter(i => i.genres?.includes(g));
      if (filtered.length > 2) genreCats.push({ title: g, items: shuffleArray(filtered), icon: null });
    });

    return [...cats, ...shuffleArray(genreCats)];
  }, [items, sagas, searchQuery, t, isLibrary]);

  const rawDisplayItems = useMemo(() => searchQuery
    ? items.filter(i =>
        normalizeText([i.title, i.displayTitle, i.description].join(' ')).includes(normalizeText(searchQuery))
      )
    : (isLibrary ? items : categoriesData.find(c => c.title === selectedCategory?.title)?.items || []),
    [searchQuery, items, selectedCategory, categoriesData, isLibrary]);

  const availableGenres = useMemo(() => Array.from(new Set(rawDisplayItems.flatMap(i => i.genres || []))).filter(g => g && g.toLowerCase() !== 'saga').sort(), [rawDisplayItems]);

  const processedDisplayItems = useMemo(() => {
    let result = [...rawDisplayItems];
    if (filterGenres.length > 0) result = result.filter(i => i.genres?.some(g => filterGenres.includes(g)));
    if (filterQualities.length > 0) result = result.filter(i => filterQualities.includes(i.videoQuality));
    if (filterLanguages.length > 0) result = result.filter(i => i.language && i.language.split(',').map(l => l.trim()).some(l => filterLanguages.includes(l)));
    if (filterYears.length > 0) result = result.filter(i => filterYears.includes(i.year?.toString()));

    if (sortBy === 'az') {
        result.sort((a, b) => (a.displayTitle || a.title).localeCompare(b.displayTitle || b.title));
    } else if (sortBy === 'za') {
        result.sort((a, b) => (b.displayTitle || b.title).localeCompare(a.displayTitle || a.title));
    } else if (sortBy === 'rating') {
        result.sort((a, b) => {
            const ra = a.rating && a.rating !== 'N/A' ? parseFloat(a.rating) : 0;
            const rb = b.rating && b.rating !== 'N/A' ? parseFloat(b.rating) : 0;
            return rb - ra;
        });
    } else if (sortBy === 'year') {
        result.sort((a, b) => {
            const ya = a.year && a.year !== '?' ? parseInt(a.year) : 0;
            const yb = b.year && b.year !== '?' ? parseInt(b.year) : 0;
            return yb - ya;
        });
    }

    return result;
  }, [rawDisplayItems, filterGenres, filterQualities, filterLanguages, filterYears, sortBy]);

  const sagaItems = useMemo(() => {
     if (!selectedItem || selectedItem.isSaga || !selectedItem.collection) return [];
     return items.filter(i => !i.isSaga && i.collection?.id === selectedItem.collection.id && i.id !== selectedItem.id);
  }, [selectedItem, items]);

  const renderFiltersAndSorting = () => {
    const hasActiveFilters = filterGenres.length > 0 || filterQualities.length > 0 || filterLanguages.length > 0 || filterYears.length > 0;
    return (
      <div className="flex flex-col gap-3 md:gap-4 w-full lg:w-auto mt-4 md:mt-0">
        <div className="flex flex-wrap items-center gap-2 md:gap-3 w-full">
            <div className="relative flex-1 min-w-[130px] lg:flex-none">
                <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
                <select aria-label={t.filtro_genero} value="default" onChange={e => { if (e.target.value !== 'default' && !filterGenres.includes(e.target.value)) setFilterGenres([...filterGenres, e.target.value]); }} className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate">
                    <option value="default" disabled>{t.filtro_genero}</option>
                    {availableGenres.filter(g => !filterGenres.includes(g)).map(g => <option key={g} value={g}>{g}</option>)}
                </select>
            </div>
            <div className="relative flex-1 min-w-[150px] lg:flex-none">
                <ArrowDownWideNarrow className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
                <select aria-label={t.orden_defecto} value={sortBy} onChange={e => setSortBy(e.target.value)} className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate">
                <option value="default">{t.orden_defecto}</option>
                <option value="az">{t.orden_az}</option>
                <option value="za">{t.orden_za}</option>
                <option value="rating">{t.orden_rating}</option>
                <option value="year">{t.orden_year}</option>
                </select>
            </div>
        </div>
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 mt-1">
                           {filterGenres.map(g => <button key={g} type="button" onClick={() => setFilterGenres(filterGenres.filter(value => value !== g))}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-xs">{g} <X size={14}/></button>)}
              <button onClick={() => { setFilterGenres([]); setFilterQualities([]); setFilterLanguages([]); setFilterYears([]); }} className="text-[11px] text-[#e5a00d] underline transition-colors">{t.limpiar}</button>
          </div>
        )}
      </div>
    );
  };

  const renderGridOrList = (arrayToRender) => {
    if (arrayToRender.length === 0) return <div className="text-gray-500 font-medium py-10 text-center w-full">Sin resultados.</div>;

    if (viewMode === 'list') {
      return (
        <div className="flex flex-col gap-3 md:gap-4 w-full">
          {arrayToRender.map(item => (
            <div key={item.id} className="group cursor-pointer flex gap-4 md:gap-6 bg-neutral-900/30 hover:bg-neutral-800/60 border border-white/5 rounded-xl p-3 md:p-4 transition-all" {...cardAction(() => openModal(item))}>
               <div className="w-20 md:w-28 shrink-0 aspect-[2/3] rounded-lg overflow-hidden shadow-lg group-hover:scale-105 transition-transform">
                 <LazyImage src={item.image} alt={item.displayTitle || item.title} className="w-full h-full object-cover" />
               </div>
               <div className="flex flex-col justify-center flex-1">
                 <h4 className="font-bold text-sm md:text-xl text-white mb-1 md:mb-2 group-hover:text-[#e5a00d] transition-colors">{item.displayTitle || item.title}</h4>
                 {!item.isSaga && (
                   <div className="flex flex-wrap items-center gap-2 md:gap-3 text-xs md:text-sm text-gray-400 mb-2 md:mb-3">
                     <span className="font-bold text-white">{item.year}</span>
                     {item.rating && item.rating !== 'N/A' && <span className="flex items-center gap-1 text-[#e5a00d]"><Star size={12} fill="currentColor"/> {item.rating}</span>}
                     {item.videoQuality && <span className="border border-gray-600 px-1.5 py-0.5 rounded text-[10px] md:text-xs">{item.videoQuality}</span>}
                     <span className="hidden sm:inline">•</span>
                     <span className="hidden sm:inline">{item.genres?.join(', ')}</span>
                   </div>
                 )}
                 {item.isSaga && <div className="text-xs md:text-sm text-[#e5a00d] font-bold tracking-widest mb-2 uppercase">{t.coleccion_oficial}</div>}
                 <p className="text-xs md:text-sm text-gray-500 line-clamp-2 md:line-clamp-3">{item.description}</p>
               </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 md:gap-6">
        {arrayToRender.map(item => (
          <div key={item.id} className="group cursor-pointer flex flex-col" {...cardAction(() => openModal(item))}>
            <div className="aspect-[2/3] rounded-lg overflow-hidden border border-white/5 bg-neutral-900 group-hover:scale-105 transition-transform duration-300 shadow-xl">
              <LazyImage src={item.image} alt={item.displayTitle || item.title} className="w-full h-full object-cover" />
            </div>
            <h4 className="mt-2 md:mt-3 font-bold text-[11px] md:text-sm line-clamp-2 pb-1 pr-1 group-hover:text-[#e5a00d] transition-colors">{item.displayTitle || item.title}</h4>
          </div>
        ))}
      </div>
    );
  };

  if (loading) {
      return (
          <div role="status" className="h-screen flex flex-col items-center justify-center gap-5">
            <div className="w-12 h-12 border-4 border-[#e5a00d] border-t-transparent rounded-full animate-spin"></div>
            <p className="text-gray-500 font-medium animate-pulse">{t.sinc_biblio}</p>
          </div>
      );
  }

  return (
    <div onKeyDown={moveCardFocus} className="animate-in fade-in duration-300">
        {error && <div role="alert" className="mx-4 mt-36 rounded-xl border border-red-500/30 bg-neutral-900 p-6 text-center md:mx-12">
          <h2 className="mb-2 text-lg font-bold text-red-400">{t.error_fallo}</h2>
          <p className="text-sm text-gray-300">{error}</p>
          <button type="button" onClick={() => setReloadAttempt(value => value + 1)} className="mt-4 rounded-lg bg-[#e5a00d] px-4 py-2 font-bold text-black">Reintentar</button>
        </div>}
        {paramV && !selectedItem && !error && <p role="status" className="pt-36 text-center text-gray-300">Esta ficha no está disponible. <button className="text-[#e5a00d] underline" onClick={closeModal}>{t.volver}</button></p>}
        {!items.length && !error && <p role="status" className="pt-36 text-center text-gray-400">La biblioteca todavía no contiene películas.</p>}
        {heroItem && !isLibrary && !searchQuery && !selectedCategory && (
        <div className="relative h-[max(28rem,55vh)] md:h-[max(30rem,57vh)] w-full mb-6 md:mb-12 overflow-hidden">
            <img src={heroItem.backdrop || heroItem.image} className="w-full h-full object-cover object-top sm:object-center opacity-90 md:opacity-100" alt="Hero Banner" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0f0f0f] via-[#0f0f0f]/80 md:via-[#0f0f0f]/60 to-transparent"></div>
            <div className="absolute inset-0 bg-gradient-to-t from-[#0f0f0f] via-[#0f0f0f]/20 md:via-transparent to-transparent"></div>
            
            <div className="absolute bottom-6 md:bottom-20 left-4 md:left-12 right-4 md:right-12 z-10 flex flex-col justify-end pt-24">
                <div className="flex items-center gap-2 text-[#e5a00d] font-bold text-[10px] md:text-xs uppercase tracking-[0.2em] mb-2 md:mb-4 drop-shadow-md">
                    <Film size={14} /> {t.recomendado_para_ti}
                </div>
                <h1 className="text-3xl sm:text-5xl md:text-5xl lg:text-6xl font-black text-white mb-3 md:mb-4 leading-tight drop-shadow-2xl max-w-3xl lg:max-w-4xl">
                    {heroItem.displayTitle || heroItem.title}
                </h1>
                <p className="text-gray-200 text-sm sm:text-base md:text-base lg:text-lg font-normal mb-6 md:mb-8 max-w-[95%] md:max-w-2xl lg:max-w-3xl leading-relaxed drop-shadow-lg line-clamp-3 md:line-clamp-4">
                    {heroItem.description}
                </p>
                <button onClick={() => openModal(heroItem)} className="flex items-center justify-center gap-2 md:gap-3 bg-[#e5a00d] hover:bg-[#c9890a] text-black font-extrabold py-3 md:py-4 px-8 md:px-10 rounded-full transition-all hover:scale-105 shadow-[0_0_20px_rgba(229,160,13,0.3)] w-max text-xs md:text-base">
                    <Info size={20} /> {t.ver_detalles}
                </button>
            </div>
        </div>
        )}

        <div className={isLibrary || searchQuery || selectedCategory ? 'pt-36 md:pt-32 px-4 md:px-12' : 'relative z-20 -mt-8 md:-mt-16'}>
            {isLibrary || searchQuery || selectedCategory ? (
                <div>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 md:mb-8">
                    <h2 className="text-xl md:text-3xl font-bold text-white flex items-center gap-2">
                        {!isLibrary && selectedCategory && <button type="button" aria-label={t.volver} onClick={() => setSelectedCategory(null)} className="mr-2 text-gray-400 hover:text-[#e5a00d] transition-colors"><ChevronLeft size={28}/></button>}
                        {searchQuery ? t.resultados : isLibrary ? t.pelis : selectedCategory.title}
                    </h2>
                    <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
                        {renderFiltersAndSorting()}
                        <div className="flex items-center gap-1 bg-neutral-900/80 p-1 rounded-lg border border-white/5 w-max">
                            <button type="button" aria-label="Cuadrícula" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')} className={`p-1.5 md:p-2 rounded-md ${viewMode === 'grid' ? 'bg-[#e5a00d] text-black shadow' : 'text-gray-400 hover:text-white'}`}><Grid size={16}/></button>
                            <button type="button" aria-label="Lista" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')} className={`p-1.5 md:p-2 rounded-md ${viewMode === 'list' ? 'bg-[#e5a00d] text-black shadow' : 'text-gray-400 hover:text-white'}`}><ListIcon size={16}/></button>
                        </div>
                    </div>
                    </div>
                    {renderGridOrList(processedDisplayItems.slice(0, visibleCount))}
                    {processedDisplayItems.length > visibleCount && (
                    <div className="flex justify-center mt-10">
                        <button onClick={() => setPagination({ key: displayKey, count: visibleCount + 100 })} className="bg-neutral-800 hover:bg-[#e5a00d] text-white hover:text-black font-bold py-3 px-8 rounded-full border border-white/10 hover:scale-105 text-sm md:text-base">
                            {t.cargar_mas}
                        </button>
                    </div>
                    )}
                </div>
            ) : (
                categoriesData.map((cat, idx) => (
                    <MovieRow key={idx} title={cat.title} items={cat.items} onSelect={openModal} onCategoryClick={setSelectedCategory} icon={cat.icon} eager={idx === 0} t={t} />
                ))
            )}
        </div>

        {selectedItem && (
            <MovieDialog title={selectedItem.displayTitle || selectedItem.title} onClose={closeModal}>
                <div className="absolute inset-0" onClick={closeModal}></div>
                <div className="bg-[#1a1a1c] w-full h-full md:h-auto md:max-w-6xl md:rounded-2xl overflow-hidden shadow-[0_0_100px_rgba(0,0,0,0.8)] relative flex flex-col sm:flex-row max-h-[100vh] sm:max-h-[95vh] animate-in zoom-in-95 duration-300">
                    <button type="button" aria-label={t.volver} onClick={closeModal} className="absolute top-4 right-4 z-50 p-2 bg-black/50 hover:bg-[#e5a00d] text-white hover:text-black rounded-full transition-all"><X size={24} /></button>
                    <div className="w-full sm:w-[300px] lg:w-[400px] relative shrink-0 h-[35vh] sm:h-auto bg-black">
                        <img src={selectedItem.image} className="w-full h-full object-contain sm:object-cover" alt="Poster" />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1c] via-transparent sm:bg-gradient-to-r sm:from-transparent sm:to-[#1a1a1c]"></div>
                    </div>
                    
                    <div className="flex-1 p-6 md:p-10 flex flex-col overflow-y-auto">
                        {selectedItem.isSaga ? (
                            <div className="flex flex-col flex-1">
                                <div className="text-[#e5a00d] font-bold text-xs md:text-sm mb-2 flex items-center gap-1 uppercase tracking-widest"><Layers size={14}/> {t.coleccion_oficial}</div>
                                <h2 className="text-3xl md:text-5xl lg:text-6xl font-black text-white mb-6 leading-snug pb-2">{selectedItem.displayTitle || selectedItem.title}</h2>
                                <p className="text-gray-400 text-sm md:text-base lg:text-lg font-light leading-relaxed mb-8">{t.pelis_biblioteca?.split(' (')[0]}</p>
                                <div className="mt-4 flex flex-col gap-8 shrink-0 pb-4">
                                   <div className="w-full">
                                      <h4 className="text-white font-bold text-sm md:text-base mb-4 border-b border-white/10 pb-2">{t.pelis_biblioteca} ({selectedItem.movies?.length})</h4>
                                      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-3 md:gap-4">
                                         {selectedItem.movies?.map(movie => (
                                            <div key={movie.id} className="cursor-pointer group flex flex-col" {...cardAction(() => openModal(movie))}>
                                               <div className="aspect-[2/3] rounded-md overflow-hidden relative shadow-lg">
                                                   <LazyImage src={movie.image} alt={movie.displayTitle || movie.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                                               </div>
                                               <p className="text-[11px] md:text-xs font-semibold text-gray-200 mt-2 line-clamp-2 leading-normal pb-1 group-hover:text-[#e5a00d]">{movie.displayTitle || movie.title}</p>
                                               <p className="text-[9px] md:text-[10px] text-gray-500">{movie.year}</p>
                                            </div>
                                         ))}
                                      </div>
                                   </div>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col flex-1">
                                <div className="flex flex-wrap gap-2 mb-3">
                                  {selectedItem.genres?.map(g => (
                                    <span key={g} className="text-[#e5a00d] text-[10px] md:text-xs font-black uppercase tracking-widest">{g}</span>
                                  ))}
                                </div>
                                {selectedItem.collection && (
                                    <div className="text-gray-400 font-bold text-xs md:text-sm mb-2 flex items-center gap-1 cursor-pointer hover:text-white transition-colors" {...cardAction(() => openModal(sagas.find(s => s.id === `saga-${selectedItem.collection.id}`)), false)}>
                                        <Layers size={14}/> {selectedItem.collection.name} <ChevronRight size={14}/>
                                    </div>
                                )}
                                <h2 className="text-3xl md:text-5xl lg:text-6xl font-black text-white mb-6 leading-snug pb-2">{selectedItem.displayTitle || selectedItem.title}</h2>
                                <div className="flex flex-wrap items-center gap-3 md:gap-4 mb-6">
                                  <div className="flex flex-col">
                                    <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.año}</span>
                                    <span className="text-white font-bold">{selectedItem.year}</span>
                                  </div>
                                  <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                                  <div className="flex flex-col">
                                    <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">TMDB</span>
                                    <span className="text-white font-bold flex items-center gap-1"><Star size={14} className="text-[#e5a00d]" fill="currentColor"/> {selectedItem.rating}</span>
                                  </div>
                                  <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                                  <div className="flex flex-col">
                                    <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.calidad}</span>
                                    <span className={`inline-flex items-center justify-center leading-none px-2 py-1 rounded text-[10px] md:text-[11px] font-black mt-1 uppercase border ${selectedItem.videoQuality === '4K' ? 'bg-[#e5a00d] text-black border-[#e5a00d]' : 'bg-white/10 text-white border-white/20'}`}>
                                        {selectedItem.videoQuality}
                                    </span>
                                  </div>
                                  <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                                  <div className="flex flex-col">
                                    <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.idiomas}</span>
                                    <span className="text-gray-300 font-medium text-xs md:text-sm mt-1">{selectedItem.language}</span>
                                  </div>
                                </div>
                                <p className="text-gray-400 text-sm md:text-base lg:text-lg font-light leading-relaxed mb-8">{selectedItem.description}</p>
                                
                                {selectedItem.link !== '#' ? (
                                   <a href={selectedItem.link} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-3 bg-[#e5a00d] hover:bg-[#c9890a] text-black font-black py-4 px-6 md:px-10 rounded-full text-sm md:text-lg transition-all hover:scale-105 shadow-xl shadow-[#e5a00d]/10 w-full md:w-max group shrink-0">
                                     <Download size={22} className="group-hover:translate-y-1 transition-transform" /> {t.descargar}
                                   </a>
                                ) : (
                                   <button disabled className="flex items-center justify-center gap-3 bg-neutral-800 text-gray-500 font-black py-4 px-6 md:px-10 rounded-full text-sm md:text-lg cursor-not-allowed w-full md:w-max shrink-0">
                                     <AlertTriangle size={22} /> {t.enlace_no_disp}
                                   </button>
                                )}
                                
                                <div className="mt-12 flex flex-col gap-2 shrink-0 pb-4">
                                   {sagaItems.length > 0 && (
                                      <MovieRow 
                                          title={t.mas_saga}
                                          items={sagaItems} 
                                          onSelect={openModal} 
                                          icon={<Layers size={18} />} 
                                          isModal={true}
                                          onTitleClick={() => openModal(sagas.find(s => s.id === `saga-${selectedItem.collection.id}`))}
                                          t={t}
                                      />
                                   )}
                                   {items.filter(i => !i.isSaga && i.id !== selectedItem.id && i.genres?.some(g => selectedItem.genres?.includes(g))).length > 0 && (
                                      <MovieRow 
                                          title={t.titulos_similares}
                                          items={shuffleArray(items.filter(i => !i.isSaga && i.id !== selectedItem.id && i.genres?.some(g => selectedItem.genres?.includes(g))))} 
                                          onSelect={openModal} 
                                          icon={<Star size={18} />} 
                                          isModal={true}
                                          t={t}
                                      />
                                   )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </MovieDialog>
        )}
    </div>
  );
}
