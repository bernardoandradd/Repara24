import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Cliente from './Cliente.jsx';
import Plomero from './Plomero.jsx';
import Admin from './Admin.jsx';
import { LoadingState, ToastProvider, useToast } from './Toast.jsx';

const ROLE_PATH = { cliente: '/cliente', plomero: '/plomero', admin: '/admin' };

function AppShell() {
  const navigate = useNavigate();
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
    localStorage.setItem('repara24_role', role);
    window.scrollTo(0, 0);
  }, [role]);

  function go(nextRole) {
    navigate(ROLE_PATH[nextRole]);
  }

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
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-row">
          <img className="brand-logo" src="/logo-repara24.jpg" alt="Repara24, plomería de confianza" />
          <span className="pilot-chip">Querétaro</span>
        </div>
        <div className="role-switch" role="tablist" aria-label="Cambiar rol de demostración">
          <button className={role === 'cliente' ? 'active' : ''} onClick={() => go('cliente')}>Cliente</button>
          <button className={role === 'plomero' ? 'active' : ''} onClick={() => go('plomero')}>Plomero</button>
          <button className={role === 'admin' ? 'active' : ''} onClick={() => go('admin')}>Admin</button>
        </div>
      </header>

      <Routes>
        <Route path="/" element={<Navigate to="/cliente" replace />} />
        <Route path="/cliente" element={<Cliente boot={boot} />} />
        <Route path="/plomero" element={<Plomero boot={boot} />} />
        <Route path="/admin" element={<Admin boot={boot} onReset={() => api('/api/bootstrap').then(setBoot)} />} />
      </Routes>

      <nav className="bottom-nav" aria-label="Roles">
        <button className={role === 'cliente' ? 'active' : ''} onClick={() => go('cliente')}>Cliente</button>
        <button className={role === 'plomero' ? 'active' : ''} onClick={() => go('plomero')}>Plomero</button>
        <button className={role === 'admin' ? 'active' : ''} onClick={() => go('admin')}>Admin</button>
      </nav>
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
