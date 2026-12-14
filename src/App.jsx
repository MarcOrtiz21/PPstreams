import React, { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Link, Routes, Route, Navigate, useSearchParams } from 'react-router-dom';
import Navbar from './components/Navbar';
import Catalog from './pages/Catalog';
import { seriesText } from './lib/seriesText';

const Router = import.meta.env.MODE === 'offline-demo' ? HashRouter : BrowserRouter;
const Series = lazy(() => import('./pages/Series'));

const Live = lazy(() => import('./pages/Live'));

class RouteBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto max-w-lg px-6 pt-40 text-center">
        <h1 className="text-2xl font-bold text-white">No se pudo abrir esta sección</h1>
        <p className="my-4 text-gray-300">Comprueba tu conexión o recarga la página para usar la última versión.</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-[#e5a00d] px-5 py-3 font-bold text-black">Recargar página</button>
        <Link to="/inicio" className="ml-4 underline">Volver a Inicio</Link>
      </main>
    );
  }
}

function RootRedirect() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab');
  
  if (tab === 'directos' || searchParams.has('code')) {
      return <Navigate to="/directos" replace />;
  }
  return <Navigate to="/inicio" replace />;
}

export default function App() {
  const [appLang, setAppLang] = useState(() => {
    try { const saved = localStorage.getItem('elpepestreams_lang'); return Object.hasOwn(seriesText, saved) ? saved : 'es'; } catch { return 'es'; }
  });

  useEffect(() => {
    document.documentElement.lang = appLang;
    try { localStorage.setItem('elpepestreams_lang', appLang); } catch { /* Storage is optional. */ }
  }, [appLang]);

  useEffect(() => {
    document.title = import.meta.env.MODE === 'offline-demo' ? 'DEMO · ElPepeStreams' : 'ElPepeStreams';
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🍿</text></svg>";
  }, []);

  return (
    <Router>
      <div className="bg-[#0f0f0f] text-gray-200 font-sans min-h-screen overflow-x-hidden pb-20 selection:bg-[#e5a00d] selection:text-black">
        
        <Navbar appLang={appLang} setAppLang={setAppLang} />

        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/inicio" element={<Catalog appLang={appLang} category="inicio" />} />
          <Route path="/pelis" element={<Catalog appLang={appLang} category="pelis" />} />
          <Route path="/series" element={<RouteBoundary key="series"><Suspense fallback={<p role="status" className="pt-36 text-center">{seriesText[appLang].loading}</p>}><Series key={appLang} appLang={appLang} /></Suspense></RouteBoundary>} />
          <Route path="/directos" element={<RouteBoundary key="live"><Suspense fallback={<p role="status" className="pt-36 text-center">Cargando Directos…</p>}><Live appLang={appLang} /></Suspense></RouteBoundary>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

      </div>
    </Router>
  );
}
