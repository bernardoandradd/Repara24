import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Cliente from './Cliente.jsx';
import Plomero from './Plomero.jsx';
import Admin from './Admin.jsx';

const ROLE_PATH = { cliente: '/cliente', plomero: '/plomero', admin: '/admin' };

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [boot, setBoot] = useState(null);
  const [error, setError] = useState('');
  const [plumberId, setPlumberId] = useState(() => localStorage.getItem('repara24_plumber') || 'pl_carlos');

  const role = useMemo(() => {
    if (location.pathname.startsWith('/plomero')) return 'plomero';
    if (location.pathname.startsWith('/admin')) return 'admin';
    return 'cliente';
  }, [location.pathname]);

  useEffect(() => {
    api('/api/bootstrap')
      .then(setBoot)
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    localStorage.setItem('repara24_role', role);
    window.scrollTo(0, 0);
  }, [role]);

  useEffect(() => {
    localStorage.setItem('repara24_plumber', plumberId);
  }, [plumberId]);

  function go(nextRole) {
    navigate(ROLE_PATH[nextRole]);
  }

  if (error) {
    return <div className="page"><p className="error">{error}</p></div>;
  }
  if (!boot) {
    return (
      <div className="hero" style={{ minHeight: '100vh', borderRadius: 0 }}>
        <img src="/logo-repara24.jpg" alt="Repara24, plomería de confianza" />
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
        <Route path="/plomero" element={<Plomero boot={boot} plumberId={plumberId} setPlumberId={setPlumberId} />} />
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
