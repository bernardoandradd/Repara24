import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import Cliente from './Cliente.jsx';
import Plomero from './Plomero.jsx';
import Admin from './Admin.jsx';
import { LoadingState, ToastProvider, useToast } from './Toast.jsx';

function AppShell() {
  const location = useLocation();
  const toast = useToast();
  const [boot, setBoot] = useState(null);
  const [error, setError] = useState('');

  const role = useMemo(() => {
    if (location.pathname.startsWith('/plomero')) return 'plomero';
    if (location.pathname.startsWith('/admin')) return 'admin';
    return 'cliente';
  }, [location.pathname]);

  useEffect(() => {
    api('/api/bootstrap')
      .then(setBoot)
      .catch((err) => {
        setError(err.message);
        toast.error(err.message);
      });
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [role]);

  if (error) {
    return <div className="page"><p className="error">{error}</p></div>;
  }
  if (!boot) {
    return (
      <div className="hero boot-hero">
        <img src="/logo-repara24.jpg" alt="Repara24, plomería de confianza" />
        <LoadingState label="Cargando Repara24…" />
      </div>
    );
  }

  return (
    <div className={`app-shell role-${role}`}>
      <header className="topbar">
        <div className="brand-row">
          <Link to={role === 'cliente' ? '/' : `/${role}`} className="brand-link">
            <img className="brand-logo" src="/logo-repara24.jpg" alt="Repara24, plomería de confianza" />
          </Link>
          <span className="pilot-chip">{role === 'admin' ? 'Operador' : role === 'plomero' ? 'Plomero' : 'Querétaro'}</span>
        </div>
      </header>

      <Routes>
        <Route path="/" element={<Cliente boot={boot} />} />
        <Route path="/cliente" element={<Cliente boot={boot} />} />
        <Route path="/plomero" element={<Plomero boot={boot} />} />
        <Route path="/admin" element={<Admin boot={boot} onReset={() => api('/api/bootstrap').then(setBoot)} />} />
      </Routes>

      {role === 'cliente' ? (
        <footer className="site-footer">
          <p>Repara24 · Plomería de confianza en Querétaro</p>
          <Link to="/plomero">Soy plomero</Link>
        </footer>
      ) : (
        <footer className="site-footer">
          <Link to="/">Volver al inicio</Link>
        </footer>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
