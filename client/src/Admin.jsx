import { useEffect, useRef, useState } from 'react';
import { api, jobShareText, mxn, PAYMENT_LABEL, STATUS_LABEL, trackingUrl, whatsappShareUrl } from './api.js';
import { LoadingState, useToast } from './Toast.jsx';

const TABS = [
  ['live', 'Pedidos en vivo'],
  ['leads', 'Leads omnicanal'],
  ['bot', 'Simulador Bot WhatsApp'],
  ['plumbers', 'Plomeros'],
  ['pay', 'Pagos y Respaldo'],
];

const EMPTY_ORDER = {
  channel: 'whatsapp',
  name: '',
  phone: '',
  address: '',
  zone: 'Zibatá',
  message: '',
  service_id: 'svc_wc',
  custom_name: '',
  custom_price_mxn: '',
  payment_mode: 'pilot_transfer',
};

export default function Admin({ boot, onReset }) {
  const toast = useToast();
  const [session, setSession] = useState(null);
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState('live');
  const [data, setData] = useState(null);
  const [omni, setOmni] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [fees, setFees] = useState(boot.settings);
  const [speiRef, setSpeiRef] = useState({});
  const [resetConfirm, setResetConfirm] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const [manual, setManual] = useState(EMPTY_ORDER);
  const [convert, setConvert] = useState({});
  const [lastCreated, setLastCreated] = useState(null);
  const [showCatalog, setShowCatalog] = useState(false);
  const [botPhone, setBotPhone] = useState('4425550166');
  const [botText, setBotText] = useState('');
  const [botPhoto, setBotPhoto] = useState(false);
  const [botChat, setBotChat] = useState(null);
  const botChatRef = useRef(null);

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

  useEffect(() => {
    const box = botChatRef.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
  }, [botChat?.transcript?.length, tab]);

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
      const result = await action();
      await load();
      setNotice(ok);
      toast.success(ok);
      return result;
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  function convertState(lead) {
    return convert[lead.id] || {
      service_id: data?.services?.find((service) => service.active)?.id || 'svc_diagnostico',
      custom_name: '',
      custom_price_mxn: '',
      payment_mode: 'pilot_transfer',
      phone: lead.customer_phone || '',
      address: lead.address || '',
      zone: lead.zone || 'Zibatá',
    };
  }

  if (!session) {
    return <main className="page"><LoadingState label="Revisando sesión de operador…" /></main>;
  }

  if (!session.authenticated) {
    return (
      <main className="page">
        <section className="login-card card stack">
          <p className="eyebrow">Operador del piloto</p>
          <h1 className="display">Centro de operación</h1>
          <p className="muted">Entra con la contraseña de operador para despachar pedidos, leads y pagos.</p>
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

  const liveJobs = data.jobs.filter((job) => !['released', 'cancelled', 'lead'].includes(job.status));

  return (
    <main className="page uber-page">
      <div className="spread">
        <div>
          <p className="eyebrow">Operador del piloto</p>
          <h1 className="display">Centro Repara24</h1>
        </div>
        <button className="btn ghost" onClick={logout}>Salir</button>
      </div>
      <div className="grid-2" style={{ marginTop: 12 }}>
        <article className="card"><p className="eyebrow">En radar</p><div className="price">{data.stats.open_jobs}</div></article>
        <article className="card"><p className="eyebrow">Leads</p><div className="price">{data.stats.open_leads || 0}</div></article>
      </div>
      <div className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {busy ? <LoadingState label="Actualizando panel…" /> : null}
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok">{notice}</p> : null}

      {tab === 'live' && (
        <div className="stack">
          {liveJobs.length === 0 ? <p className="muted">No hay pedidos en vivo ahora.</p> : null}
          {liveJobs.map((job) => (
            <article key={job.id} className="card stack">
              <div className="spread">
                <strong>{job.service_name || job.problem_text}</strong>
                <span className="badge navy">{STATUS_LABEL[job.status] || job.status}</span>
              </div>
              <p className="small muted">{job.customer?.name} · {job.zone} · {job.plumber?.name || 'Sin plomero'} · {job.total_mxn ? mxn(job.total_mxn) : 'Sin cobro'}</p>
              {job.warranty_folio ? <p className="small">Folio {job.warranty_folio}</p> : null}
              {job.customer?.phone ? <p className="small">Tel. {job.customer.phone}</p> : null}
              {job.address ? <p className="small muted">{job.address}</p> : null}
              <p className="small">{PAYMENT_LABEL[job.payment_mode] || job.payment_label}</p>
              {job.warranty_folio ? (
                <div className="row">
                  <button className="btn ghost" onClick={() => navigator.clipboard.writeText(trackingUrl(job.warranty_folio)).then(() => toast.success('Enlace copiado.'))}>Copiar seguimiento</button>
                  <a className="btn" href={whatsappShareUrl(jobShareText(job))} target="_blank" rel="noreferrer">WhatsApp</a>
                </div>
              ) : null}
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
        </div>
      )}

      {tab === 'leads' && omni && (
        <div className="stack">
          <section className="card stack">
            <h2>Capturar pedido manual</h2>
            <p className="small muted">Para llamadas, WhatsApp, Instagram o Facebook. Se genera folio, enlace de seguimiento y botón de WhatsApp.</p>
            <label>Canal
              <select value={manual.channel} onChange={(e) => setManual({ ...manual, channel: e.target.value })}>
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
                <option value="phone">Teléfono</option>
                <option value="web">Web</option>
              </select>
            </label>
            <label>Nombre<input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} /></label>
            <label>Teléfono a 10 dígitos<input value={manual.phone} onChange={(e) => setManual({ ...manual, phone: e.target.value })} inputMode="tel" /></label>
            <label>Dirección<input value={manual.address} onChange={(e) => setManual({ ...manual, address: e.target.value })} /></label>
            <label>Colonia<input value={manual.zone} onChange={(e) => setManual({ ...manual, zone: e.target.value })} /></label>
            <label>Problema<textarea value={manual.message} onChange={(e) => setManual({ ...manual, message: e.target.value })} /></label>
            <label>Servicio
              <select value={manual.service_id} onChange={(e) => setManual({ ...manual, service_id: e.target.value })}>
                {data.services.filter((service) => service.active).map((service) => (
                  <option key={service.id} value={service.id}>{service.name} · {mxn(service.price_mxn)}</option>
                ))}
                <option value="">Cotización piloto</option>
              </select>
            </label>
            {!manual.service_id ? (
              <>
                <label>Nombre de cotización<input value={manual.custom_name} onChange={(e) => setManual({ ...manual, custom_name: e.target.value })} /></label>
                <label>Precio MXN<input type="number" value={manual.custom_price_mxn} onChange={(e) => setManual({ ...manual, custom_price_mxn: e.target.value })} /></label>
              </>
            ) : null}
            <label>Pago
              <select value={manual.payment_mode} onChange={(e) => setManual({ ...manual, payment_mode: e.target.value })}>
                <option value="pilot_transfer">Pago en sitio / Transferencia piloto</option>
                <option value="pilot_cash">Efectivo al finalizar</option>
                <option value="demo">Pagado / Demo</option>
              </select>
            </label>
            <button className="btn block xl" disabled={busy} onClick={() => run(async () => {
              const created = await api('/api/admin/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...manual,
                  problem_text: manual.message,
                  custom_price_mxn: manual.custom_price_mxn ? Number(manual.custom_price_mxn) : undefined,
                }),
              });
              setLastCreated(created);
              setManual(EMPTY_ORDER);
            }, 'Pedido creado y enviado al radar.')}>Crear pedido y mandar al radar</button>
            <button className="btn ghost block" disabled={busy} onClick={() => run(async () => {
              const created = await api('/api/admin/omnichannel/intake', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(manual),
              });
              setLastCreated(created);
            }, 'Lead capturado con folio.')}>Solo guardar lead</button>
            <button className="btn ghost block" onClick={() => run(() => api('/api/admin/simulate-whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), 'Entrada de WhatsApp simulada.')}>Simular entrada por WhatsApp</button>
          </section>

          {lastCreated?.warranty_folio || lastCreated?.job?.warranty_folio ? (
            <section className="card stack">
              <h3>Listo para enviar al cliente</h3>
              <p>Folio {lastCreated.warranty_folio || lastCreated.job.warranty_folio}</p>
              <p className="small">{lastCreated.tracking_url}</p>
              <a
                className="btn block"
                href={whatsappShareUrl(`Repara24 · Folio ${lastCreated.warranty_folio || lastCreated.job.warranty_folio}\nSigue tu pedido: ${lastCreated.tracking_url}`)}
                target="_blank"
                rel="noreferrer"
              >
                Enviar folio por WhatsApp
              </a>
            </section>
          ) : null}

          <section className="card stack">
            <h2>Leads en vivo</h2>
            {(omni.leads || []).map((lead) => {
              const state = convertState(lead);
              return (
                <article key={lead.id} className="choice convert-card">
                  <div className="spread"><strong>{lead.channel}</strong><span className="small muted">{new Date(lead.created_at).toLocaleString('es-MX')}</span></div>
                  <div>{lead.name} · {lead.phone_masked}</div>
                  <p className="small">{lead.message}</p>
                  {lead.warranty_folio ? <p className="small">Folio {lead.warranty_folio}</p> : null}
                  {lead.tracking_url ? <p className="small muted">{lead.tracking_url}</p> : null}
                  {lead.converted ? <span className="badge ok">Ya está en radar o en curso</span> : (
                    <div className="stack">
                      <label>Servicio
                        <select value={state.service_id} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, service_id: e.target.value } })}>
                          {data.services.filter((service) => service.active).map((service) => (
                            <option key={service.id} value={service.id}>{service.name} · {mxn(service.price_mxn)}</option>
                          ))}
                          <option value="">Cotización piloto</option>
                        </select>
                      </label>
                      {!state.service_id ? (
                        <>
                          <input placeholder="Nombre de cotización" value={state.custom_name} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, custom_name: e.target.value } })} />
                          <input placeholder="Precio MXN" type="number" value={state.custom_price_mxn} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, custom_price_mxn: e.target.value } })} />
                        </>
                      ) : null}
                      <select value={state.payment_mode} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, payment_mode: e.target.value } })}>
                        <option value="pilot_transfer">Pago en sitio / Transferencia piloto</option>
                        <option value="pilot_cash">Efectivo al finalizar</option>
                        <option value="demo">Pagado / Demo</option>
                      </select>
                      <input placeholder="Teléfono a 10 dígitos" value={state.phone} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, phone: e.target.value } })} />
                      <input placeholder="Dirección" value={state.address} onChange={(e) => setConvert({ ...convert, [lead.id]: { ...state, address: e.target.value } })} />
                      <button
                        className="btn block"
                        disabled={busy}
                        onClick={() => run(async () => {
                          const result = await api(`/api/admin/leads/${lead.id}/convert`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              ...state,
                              custom_price_mxn: state.custom_price_mxn ? Number(state.custom_price_mxn) : undefined,
                            }),
                          });
                          setLastCreated(result);
                        }, 'Lead convertido y enviado al radar.')}
                      >
                        Convertir a pedido y mandar al radar
                      </button>
                    </div>
                  )}
                  {lead.tracking_url ? (
                    <div className="row">
                      <button className="btn ghost" onClick={() => navigator.clipboard.writeText(lead.tracking_url).then(() => toast.success('Enlace copiado.'))}>Copiar enlace</button>
                      <a className="btn" href={whatsappShareUrl(`Repara24 · Folio ${lead.warranty_folio}\nSigue tu pedido: ${lead.tracking_url}`)} target="_blank" rel="noreferrer">WhatsApp</a>
                    </div>
                  ) : null}
                  <button className="btn danger" onClick={() => setPendingDelete({ type: 'lead', id: lead.id, label: lead.name || lead.id })}>Eliminar lead</button>
                </article>
              );
            })}
          </section>
        </div>
      )}

      {tab === 'bot' && (
        <div className="stack">
          <section className="card stack">
            <h2>Simulador Bot WhatsApp</h2>
            <p className="small muted">Escribe como si fueras el cliente. El bot usa la misma base, crea folios reales y publica el pedido en Pedidos en vivo y en el radar de /plomero. No hace falta SIM ni Meta para probarlo.</p>
            <label>Teléfono del cliente
              <input value={botPhone} onChange={(e) => setBotPhone(e.target.value)} inputMode="tel" />
            </label>
            <div className="wa-sim-chat" ref={botChatRef}>
              {(botChat?.transcript || []).length === 0 ? <p className="muted">Escribe hola para empezar la conversación.</p> : null}
              {(botChat?.transcript || []).map((item) => (
                <div key={item.id} className={`bubble ${item.direction === 'in' ? 'me' : ''}`}>{item.body}</div>
              ))}
            </div>
            {botChat?.session?.active_folio ? (
              <p className="small">Folio activo: {botChat.session.active_folio} · {botChat.job?.status || botChat.session.step}</p>
            ) : null}
            {botChat?.tracking_url ? <p className="small muted track-url">{botChat.tracking_url}</p> : null}
            <label className="legal-check">
              <input type="checkbox" checked={botPhoto} onChange={(e) => setBotPhoto(e.target.checked)} />
              <span>Adjuntar foto de prueba en este mensaje</span>
            </label>
            <div className="row">
              <input
                value={botText}
                onChange={(e) => setBotText(e.target.value)}
                placeholder="Ej. hola, se tapó mi lavabo, SI"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    document.getElementById('wa-sim-send')?.click();
                  }
                }}
              />
              <button
                id="wa-sim-send"
                className="btn"
                disabled={busy}
                onClick={() => run(async () => {
                  const result = await api('/api/admin/whatsapp-simulator', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ phone: botPhone, text: botText, has_image: botPhoto }),
                  });
                  setBotChat(result);
                  setBotText('');
                  setBotPhoto(false);
                })}
              >
                Enviar
              </button>
            </div>
            <div className="row">
              {['hola', 'estado', 'garantia', 'humano', 'cancelar'].map((command) => (
                <button
                  key={command}
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => run(async () => {
                    const result = await api('/api/admin/whatsapp-simulator', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ phone: botPhone, text: command }),
                    });
                    setBotChat(result);
                  })}
                >
                  {command}
                </button>
              ))}
            </div>
          </section>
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

      {tab === 'pay' && (
        <div className="stack">
          <section className="card stack">
            <h2>Cobros piloto pendientes</h2>
            {(data.pending_pilot_jobs || []).length === 0 ? <p className="muted">No hay transferencias ni efectivo por confirmar.</p> : null}
            {(data.pending_pilot_jobs || []).map((job) => (
              <article key={job.id} className="choice">
                <div className="spread">
                  <strong>{job.service_name}</strong>
                  <span>{mxn(job.total_mxn)}</span>
                </div>
                <p className="small muted">{job.customer?.name} · {PAYMENT_LABEL[job.payment_mode] || job.payment_label}</p>
                <button className="btn" onClick={() => run(() => api(`/api/admin/jobs/${job.id}/mark-paid`, { method: 'POST' }), 'Cobro piloto marcado como pagado.')}>Marcar pagado</button>
              </article>
            ))}
          </section>
          <section className="stack">
            <h2>SPEI a plomeros</h2>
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
          </section>
          <section className="card stack">
            <h2>Respaldo</h2>
            <button className="btn secondary" disabled={busy} onClick={downloadBackup}>Descargar respaldo SQLite</button>
          </section>
          <section className="card stack">
            <button className="btn ghost" onClick={() => setShowCatalog((value) => !value)}>{showCatalog ? 'Ocultar catálogo y comisiones' : 'Catálogo y comisiones'}</button>
            {showCatalog ? (
              <>
                {data.services.map((service) => (
                  <ServiceEditor key={service.id} service={service} onSave={(payload) => run(() => api(`/api/admin/services/${service.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), 'Catálogo actualizado.')} />
                ))}
                <h3>Comisión de la plataforma</h3>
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
              </>
            ) : null}
          </section>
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
      <label className="row">
        <input type="checkbox" checked={Boolean(form.active)} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
        Activo en la app pública
      </label>
      <button className="btn" onClick={() => onSave({ name: form.name, description: form.description, price_mxn: Number(form.price_mxn), active: form.active })}>Guardar</button>
    </article>
  );
}
