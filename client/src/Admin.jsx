import { useEffect, useState } from 'react';
import { api, mxn, STATUS_LABEL } from './api.js';
import MapView from './MapView.jsx';
import { LoadingState, useToast } from './Toast.jsx';

const TABS = [
  ['ops', 'Operación'],
  ['catalog', 'Catálogo'],
  ['plumbers', 'Plomeros'],
  ['fees', 'Comisiones'],
  ['spei', 'SPEI'],
  ['omni', 'Omnicanal'],
];

export default function Admin({ boot, onReset }) {
  const toast = useToast();
  const [session, setSession] = useState(null);
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState('ops');
  const [data, setData] = useState(null);
  const [omni, setOmni] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [fees, setFees] = useState(boot.settings);
  const [speiRef, setSpeiRef] = useState({});
  const [resetConfirm, setResetConfirm] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);

  async function loadSession() {
    const next = await api('/api/admin/session');
    setSession(next);
    return next;
  }

  async function load() {
    const overview = await api('/api/admin/overview');
    setData(overview);
    setFees(overview.settings);
    setOmni(await api('/api/admin/omnichannel'));
  }

  useEffect(() => {
    loadSession().catch((err) => {
      setError(err.message);
      toast.error(err.message);
    });
  }, []);

  useEffect(() => {
    if (!session?.authenticated) return undefined;
    load().catch((err) => {
      setError(err.message);
      toast.error(err.message);
    });
    const timer = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [session?.authenticated]);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      setPassword('');
      await loadSession();
      toast.success('Sesión de operador iniciada.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api('/api/admin/logout', { method: 'POST' });
    setData(null);
    setOmni(null);
    await loadSession();
    toast.success('Sesión cerrada.');
  }

  async function downloadBackup() {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/backup', { credentials: 'include' });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'No se pudo descargar el respaldo.');
      }
      const blob = await response.blob();
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `repara24-backup-${stamp}.sqlite`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Respaldo descargado.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function run(action, ok = 'Listo.') {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
      await load();
      setNotice(ok);
      toast.success(ok);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!session) {
    return <main className="page"><LoadingState label="Revisando sesión de operador…" /></main>;
  }

  if (!session.authenticated) {
    return (
      <main className="page">
        <section className="login-card card stack">
          <p className="eyebrow">Operador del piloto</p>
          <h1 className="display">Panel Repara24</h1>
          <p className="muted">Entra con la contraseña de operador para ver comisiones, verificación, SPEI y respaldos.</p>
          {session.login_error ? <p className="error">{session.login_error}</p> : null}
          {session.using_dev_default ? <p className="small muted">En desarrollo puedes usar la contraseña local del README.</p> : null}
          <form className="stack" onSubmit={login}>
            <label>Contraseña
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Contraseña de operador" />
            </label>
            {error ? <p className="error">{error}</p> : null}
            <button className="btn block" disabled={busy || !session.login_available}>{busy ? 'Entrando…' : 'Entrar al panel'}</button>
          </form>
        </section>
      </main>
    );
  }

  if (!data) return <main className="page"><LoadingState label="Cargando panel…" /></main>;

  const origin = window.location.origin;
  const curlOmni = `curl -X POST ${origin}/api/intake/omnichannel \\\n  -H "Content-Type: application/json" \\\n  -d '{"channel":"whatsapp","name":"Laura Méndez","phone":"4425550101","message":"Se tapó el lavabo en Zibatá"}'`;
  const curlWa = `curl -X POST ${origin}/api/webhooks/whatsapp \\\n  -H "Content-Type: application/json" \\\n  -d '{"object":"whatsapp_business_account","entry":[{"changes":[{"value":{"contacts":[{"profile":{"name":"Laura Méndez"}}],"messages":[{"from":"524425550101","text":{"body":"Hay una fuga bajo el lavabo"}}]}}]}]}'`;

  return (
    <main className="page">
      <div className="spread">
        <div>
          <p className="eyebrow">Operador del piloto</p>
          <h1 className="display">Panel Repara24</h1>
        </div>
        <button className="btn ghost" onClick={logout}>Salir</button>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn secondary" disabled={busy} onClick={downloadBackup}>Descargar respaldo</button>
      </div>
      <div className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {busy ? <LoadingState label="Actualizando panel…" /> : null}
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok">{notice}</p> : null}

      {tab === 'ops' && (
        <div className="stack">
          <div className="grid-2">
            <article className="card"><p className="eyebrow">Abiertos</p><div className="price">{data.stats.open_jobs}</div></article>
            <article className="card"><p className="eyebrow">En curso</p><div className="price">{data.stats.active_jobs}</div></article>
            <article className="card"><p className="eyebrow">Disputas</p><div className="price">{data.stats.disputes}</div></article>
            <article className="card"><p className="eyebrow">Por verificar</p><div className="price">{data.stats.pending_plumbers}</div></article>
          </div>
          <MapView
            height={280}
            markers={data.jobs.filter((job) => job.lat && !['released', 'cancelled', 'lead'].includes(job.status)).map((job) => ({
              id: job.id, lat: job.lat, lng: job.lng,
            }))}
          />
          {data.jobs.map((job) => (
            <article key={job.id} className="card stack">
              <div className="spread">
                <strong>{job.service_name || job.problem_text}</strong>
                <span className="badge navy">{STATUS_LABEL[job.status] || job.status}</span>
              </div>
              <p className="small muted">{job.customer?.name} · {job.zone} · {job.plumber?.name || 'Sin plomero'} · {job.total_mxn ? mxn(job.total_mxn) : 'Sin cobro'}</p>
              {job.warranty_folio ? <p className="small">Garantía {job.warranty_folio}</p> : null}
              {job.customer?.phone ? <p className="small">Tel. {job.customer.phone}</p> : null}
              {job.address ? <p className="small muted">{job.address}</p> : null}
              {job.dispute_status === 'open' ? (
                <div className="stack">
                  <p>{job.dispute_reason}</p>
                  <div className="row">
                    <button className="btn" onClick={() => run(() => api(`/api/admin/jobs/${job.id}/resolve-dispute`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'release' }) }), 'Pago liberado.')}>Liberar pago</button>
                    <button className="btn ghost" onClick={() => run(() => api(`/api/admin/jobs/${job.id}/resolve-dispute`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refund' }) }), 'Reembolso registrado.')}>Reembolsar</button>
                  </div>
                </div>
              ) : null}
              <div className="row">
                {!['completed', 'released', 'cancelled'].includes(job.status) ? (
                  <button className="btn ghost" onClick={() => run(() => api(`/api/admin/jobs/${job.id}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'Cancelado por el operador' }) }), 'Servicio cancelado.')}>Cancelar</button>
                ) : null}
                <button className="btn danger" onClick={() => setPendingDelete({ type: 'job', id: job.id, label: job.service_name || job.id })}>Eliminar servicio</button>
              </div>
            </article>
          ))}
          <section className="card stack danger-zone">
            <h2>Restaurar datos de prueba</h2>
            <p className="small muted">Esto borra servicios, plomeros y leads actuales y vuelve a cargar el piloto. Escribe RESTAURAR para confirmar.</p>
            <input value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)} placeholder="Escribe RESTAURAR" />
            <button
              className="btn danger"
              disabled={busy || resetConfirm !== 'RESTAURAR'}
              onClick={() => run(async () => {
                await api('/api/admin/reset-seed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'RESTAURAR' }) });
                setResetConfirm('');
                onReset?.();
              }, 'Datos del piloto restaurados.')}
            >
              Restaurar datos de prueba
            </button>
          </section>
        </div>
      )}

      {tab === 'catalog' && (
        <div className="stack">
          {data.services.map((service) => (
            <ServiceEditor key={service.id} service={service} onSave={(payload) => run(() => api(`/api/admin/services/${service.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), 'Catálogo actualizado.')} />
          ))}
        </div>
      )}

      {tab === 'plumbers' && (
        <div className="stack">
          {data.plumbers.map((plumber) => (
            <article key={plumber.id} className="card stack">
              <div className="plumber-card">
                <img src={plumber.photo_url} alt={plumber.name} />
                <div>
                  <strong>{plumber.name}</strong>
                  <div className="small muted">{plumber.zone} · CLABE {plumber.clabe}</div>
                  <span className={`badge ${plumber.verification === 'verified' ? 'ok' : 'warn'}`}>{plumber.verification}</span>
                </div>
              </div>
              {plumber.ine_url ? <img src={plumber.ine_url} alt={`INE de ${plumber.name}`} style={{ maxHeight: 160, borderRadius: 12 }} /> : null}
              <div className="row">
                <button className="btn" onClick={() => run(() => api(`/api/admin/plumbers/${plumber.id}/verify`, { method: 'POST' }), 'Plomero verificado.')}>Aprobar</button>
                <button className="btn ghost" onClick={() => run(() => api(`/api/admin/plumbers/${plumber.id}/suspend`, { method: 'POST' }), 'Plomero suspendido.')}>Suspender</button>
                <button className="btn danger" onClick={() => setPendingDelete({ type: 'plumber', id: plumber.id, label: plumber.name })}>Eliminar plomero</button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'fees' && (
        <section className="card stack">
          <h2>Comisión de la plataforma</h2>
          <p className="muted">Entre 8% y 15%. Puede ser plana o partida entre comisión al plomero y protección al cliente.</p>
          <label>Modo
            <select value={fees.fee_mode} onChange={(e) => setFees({ ...fees, fee_mode: e.target.value })}>
              <option value="flat">Plana</option>
              <option value="split">Partida</option>
            </select>
          </label>
          {fees.fee_mode === 'flat' ? (
            <label>Comisión total %<input type="number" min="8" max="15" value={fees.platform_fee_pct} onChange={(e) => setFees({ ...fees, platform_fee_pct: e.target.value })} /></label>
          ) : (
            <>
              <label>Comisión al plomero %<input type="number" value={fees.plumber_commission_pct} onChange={(e) => setFees({ ...fees, plumber_commission_pct: e.target.value })} /></label>
              <label>Protección al cliente %<input type="number" value={fees.customer_protection_pct} onChange={(e) => setFees({ ...fees, customer_protection_pct: e.target.value })} /></label>
            </>
          )}
          <button className="btn" onClick={() => run(() => api('/api/admin/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fees) }), 'Comisiones guardadas.')}>Guardar comisiones</button>
        </section>
      )}

      {tab === 'spei' && (
        <div className="stack">
          {data.payouts.map((payout) => (
            <article key={payout.id} className="card stack">
              <div className="spread">
                <strong>{payout.plumber_name}</strong>
                <span>{mxn(payout.amount_mxn)}</span>
              </div>
              <p className="small muted">CLABE {payout.clabe}</p>
              {payout.status === 'paid' ? <p className="ok">Pagado · {payout.spei_reference}</p> : (
                <>
                  <input placeholder="Referencia SPEI" value={speiRef[payout.id] || ''} onChange={(e) => setSpeiRef({ ...speiRef, [payout.id]: e.target.value })} />
                  <button className="btn" onClick={() => run(() => api(`/api/admin/payouts/${payout.id}/mark-paid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spei_reference: speiRef[payout.id] }) }), 'SPEI marcado como pagado.')}>Marcar SPEI pagado</button>
                </>
              )}
            </article>
          ))}
        </div>
      )}

      {tab === 'omni' && omni && (
        <div className="stack">
          <section className="card stack">
            <h2>Conexiones omnicanal</h2>
            <p><strong>POST</strong> {omni.endpoints.omnichannel}</p>
            <p><strong>GET/POST</strong> {omni.endpoints.whatsapp}</p>
            <p className="small muted">Token de verificación de WhatsApp: {omni.verify_token}</p>
            <pre className="copy">{curlOmni}</pre>
            <pre className="copy">{curlWa}</pre>
            <button className="btn" onClick={() => run(() => api('/api/admin/simulate-whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), 'Entrada de WhatsApp simulada.')}>Simular entrada por WhatsApp</button>
          </section>
          <section className="card stack">
            <h2>Leads en vivo</h2>
            {omni.leads.map((lead) => (
              <article key={lead.id} className="choice">
                <div className="spread"><strong>{lead.channel}</strong><span className="small muted">{new Date(lead.created_at).toLocaleString('es-MX')}</span></div>
                <div>{lead.name} · {lead.phone_masked}</div>
                <p className="small">{lead.message}</p>
                <p className="small muted">Servicio {lead.job_id}</p>
                <button className="btn danger" onClick={() => setPendingDelete({ type: 'lead', id: lead.id, label: lead.name || lead.id })}>Eliminar lead</button>
              </article>
            ))}
          </section>
        </div>
      )}

      {pendingDelete ? (
        <section className="card stack confirm-box">
          <h3>Eliminar {pendingDelete.label}</h3>
          <p className="small muted">Esta acción no se puede deshacer. El resto de la base se queda igual.</p>
          <div className="row">
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => run(async () => {
                const path = pendingDelete.type === 'job'
                  ? `/api/admin/jobs/${pendingDelete.id}`
                  : pendingDelete.type === 'lead'
                    ? `/api/admin/leads/${pendingDelete.id}`
                    : `/api/admin/plumbers/${pendingDelete.id}`;
                await api(path, { method: 'DELETE' });
                setPendingDelete(null);
              }, 'Registro eliminado.')}
            >
              Sí, eliminar
            </button>
            <button className="btn ghost" onClick={() => setPendingDelete(null)}>Cancelar</button>
          </div>
        </section>
      ) : null}
    </main>
  );
}

function ServiceEditor({ service, onSave }) {
  const [form, setForm] = useState(service);
  return (
    <article className="card stack">
      <label>Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Descripción<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      <label>Precio MXN<input type="number" value={form.price_mxn} onChange={(e) => setForm({ ...form, price_mxn: e.target.value })} /></label>
      <button className="btn" onClick={() => onSave({ name: form.name, description: form.description, price_mxn: Number(form.price_mxn), active: true })}>Guardar</button>
    </article>
  );
}
