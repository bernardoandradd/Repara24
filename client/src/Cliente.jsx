import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api,
  jobShareText,
  mxn,
  QUERETARO_ZONES,
  STATUS_LABEL,
  TRACK_STEPS,
  trackStepIndex,
  trackingUrl,
  whatsappShareUrl,
} from './api.js';
import { LoadingState, useToast } from './Toast.jsx';

const STEPS = ['Servicio', 'Domicilio', 'Confirmar'];
const ACTIVE_STATUSES = ['paid_searching', 'accepted', 'en_route', 'on_site', 'awaiting_change_order', 'completed'];

function storedToken(jobId) {
  if (!jobId) return '';
  return sessionStorage.getItem(`repara24_job_${jobId}`) || '';
}

function rememberToken(jobId, token) {
  if (jobId && token) sessionStorage.setItem(`repara24_job_${jobId}`, token);
}

export default function Cliente({ boot }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [jobs, setJobs] = useState([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [job, setJob] = useState(null);
  const [wizard, setWizard] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState(null);
  const [jobToken, setJobToken] = useState('');

  const [serviceId, setServiceId] = useState(boot.services[0]?.id || '');
  const [problem, setProblem] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [zone, setZone] = useState('Zibatá');
  const [address, setAddress] = useState('');
  const [refs, setRefs] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState('pilot_cash');
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [trackFolio, setTrackFolio] = useState(params.get('folio') || '');
  const [trackPhone, setTrackPhone] = useState('');
  const [showTrack, setShowTrack] = useState(Boolean(params.get('folio')));
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);

  const selectedService = useMemo(
    () => boot.services.find((service) => service.id === serviceId) || boot.services[0],
    [boot.services, serviceId]
  );
  const activeJob = jobs.find((item) => ACTIVE_STATUSES.includes(item.status));

  function authOpts(id = job?.id) {
    const token = jobToken || storedToken(id) || params.get('token') || '';
    return token ? { jobToken: token } : {};
  }

  async function loadSession() {
    const next = await api('/api/customer/session');
    setSession(next);
    if (next.customer?.name) setCustomerName((current) => current || next.customer.name);
    return next;
  }

  async function loadJobs() {
    const current = session?.authenticated ? session : await loadSession();
    if (!current?.authenticated) {
      setJobs([]);
      setJobsLoading(false);
      return [];
    }
    const list = await api('/api/jobs?role=customer');
    setJobs(list);
    setJobsLoading(false);
    return list;
  }

  async function refreshJob(id) {
    const live = await api(`/api/jobs/${id}/live?role=customer`, authOpts(id));
    const next = live.job;
    setJob(next);
    if (next.chat_unlocked) setMessages(await api(`/api/jobs/${id}/messages`, authOpts(id)));
    return next;
  }

  async function openJob(id) {
    const next = await refreshJob(id);
    setParams({ job: id });
    setWizard(false);
    return next;
  }

  useEffect(() => {
    loadSession()
      .then(() => loadJobs())
      .catch((err) => {
        setError(err.message);
        toast.error(err.message);
        setJobsLoading(false);
      });
  }, []);

  useEffect(() => {
    const id = params.get('job');
    const token = params.get('token');
    const folio = params.get('folio');
    if (folio) {
      setTrackFolio(folio.toUpperCase());
      setShowTrack(true);
    }
    if (token && id) {
      rememberToken(id, token);
      setJobToken(token);
    }
    if (id) {
      openJob(id).catch((err) => {
        setError(err.message);
        toast.error(err.message);
      });
    }
  }, [params]);

  useEffect(() => {
    if (!job?.id || wizard) return undefined;
    const timer = setInterval(() => {
      refreshJob(job.id).catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [job?.id, wizard]);

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startWizard() {
    setWizard(true);
    setJob(null);
    setStep(0);
    setPhotoFile(null);
    setProblem('');
    setLegalAccepted(false);
    setParams({});
  }

  function goAddress() {
    if (!selectedService) throw new Error('Elige un servicio.');
    if (problem.trim().length < 8) throw new Error('Cuéntanos un poco más del problema.');
    if (!photoFile) throw new Error('La foto del problema es obligatoria.');
    setStep(1);
  }

  function goConfirm() {
    if (address.trim().length < 5) throw new Error('Escribe la calle, número o colonia.');
    if (customerName.trim().length < 2) throw new Error('Escribe tu nombre.');
    if (customerPhone.replace(/\D/g, '').slice(-10).length !== 10) throw new Error('Escribe tu teléfono a 10 dígitos.');
    setStep(2);
  }

  async function submitBooking() {
    if (!legalAccepted) throw new Error('Debes aceptar los Términos y Condiciones, el Aviso de Privacidad y la Política de Garantía de 30 días.');
    const zoneInfo = QUERETARO_ZONES.find((item) => item.name === zone) || QUERETARO_ZONES[0];
    const form = new FormData();
    form.append('service_id', selectedService.id);
    form.append('problem_text', problem.trim());
    form.append('photo', photoFile);
    form.append('zone', zone);
    form.append('address', address.trim());
    form.append('address_refs', refs.trim());
    form.append('lat', String(zoneInfo.lat));
    form.append('lng', String(zoneInfo.lng));
    form.append('customer_name', customerName.trim());
    form.append('customer_phone', customerPhone);
    form.append('payment_mode', paymentMode === 'card' ? (boot.stripe_enabled ? 'stripe' : 'demo') : paymentMode);
    form.append('legal_accepted', 'true');
    const created = await api('/api/jobs/book', { method: 'POST', body: form });
    rememberToken(created.id, created.access_token);
    setJobToken(created.access_token || '');
    setSession({ authenticated: true, customer: { name: customerName } });
    if (created.checkout_required && boot.stripe_enabled) {
      const checkout = await api(`/api/jobs/${created.id}/checkout`, {
        method: 'POST',
        jobToken: created.access_token,
      });
      if (checkout.url) {
        window.location.href = checkout.url;
        return;
      }
      const paid = await api(`/api/jobs/${created.id}/pay-demo`, { method: 'POST', jobToken: created.access_token });
      setJob(paid);
    } else {
      setJob(created);
    }
    setWizard(false);
    setParams({ job: created.id });
    toast.success(`Pedido listo. Folio ${created.warranty_folio}.`);
    await loadJobs();
  }

  async function lookupFolio() {
    const result = await api('/api/customer/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folio: trackFolio, phone: trackPhone }),
    });
    setSession({ authenticated: true, customer: result.customer });
    setJobs(result.jobs || []);
    setJobsLoading(false);
    if (result.job?.id) await openJob(result.job.id);
    toast.success('Listo, ya puedes seguir tu pedido.');
  }

  if (wizard) {
    return (
      <main className="page uber-page">
        <div className="steps">{STEPS.map((label, index) => <span key={label} className={index <= step ? 'on' : ''} />)}</div>
        <p className="small muted">Paso {step + 1} de 3 · {STEPS[step]}</p>
        {busy ? <LoadingState label="Enviando tu pedido…" /> : null}
        {error ? <p className="error">{error}</p> : null}

        {step === 0 && (
          <section className="stack">
            <h1 className="display">¿Qué necesitas?</h1>
            <p className="muted">Elige el servicio. El precio es cerrado en pesos y el tiempo es estimado.</p>
            <div className="service-grid">
              {boot.services.map((service) => (
                <button
                  key={service.id}
                  className={`service-card ${serviceId === service.id ? 'active' : ''}`}
                  onClick={() => setServiceId(service.id)}
                >
                  <strong>{service.name}</strong>
                  <span className="price-sm">{mxn(service.price_mxn)}</span>
                  <span className="small muted">{service.eta_label || '45–90 min'}</span>
                </button>
              ))}
            </div>
            <label>Cuéntanos el problema
              <textarea value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="Ej. El WC no baja y el agua ya se está saliendo." />
            </label>
            <label className="btn ghost block file-pick">
              {photoFile ? photoFile.name : 'Tomar o elegir foto'}
              <input type="file" accept="image/*" capture="environment" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
            </label>
            <button className="btn block xl" disabled={busy} onClick={() => run(async () => goAddress())}>Continuar</button>
            <button className="btn ghost block" onClick={() => setWizard(false)}>Cancelar</button>
          </section>
        )}

        {step === 1 && (
          <section className="card stack">
            <h2>¿A dónde vamos?</h2>
            <p className="muted">Elige tu colonia en Querétaro y escribe la dirección.</p>
            <div className="zone-row">
              {QUERETARO_ZONES.map((item) => (
                <button key={item.name} className={`choice compact ${zone === item.name ? 'active' : ''}`} onClick={() => setZone(item.name)}>{item.name}</button>
              ))}
            </div>
            <label>Calle, número y colonia
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ej. Circuito Universidades 120, Zibatá" />
            </label>
            <label>Referencias
              <input value={refs} onChange={(e) => setRefs(e.target.value)} placeholder="Portón, torre, color de casa" />
            </label>
            <label>Nombre
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Ej. Mariana López" autoComplete="name" />
            </label>
            <label>Teléfono a 10 dígitos
              <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="442 123 4567" inputMode="tel" autoComplete="tel" />
            </label>
            <button className="btn block xl" disabled={busy} onClick={() => run(async () => goConfirm())}>Ver precio y pagar</button>
            <button className="btn ghost block" onClick={() => setStep(0)}>Atrás</button>
          </section>
        )}

        {step === 2 && selectedService && (
          <section className="card stack">
            <p className="eyebrow">Precio cerrado</p>
            <h2>{selectedService.name}</h2>
            <div className="price">{mxn(selectedService.price_mxn)}</div>
            <p className="muted">{selectedService.eta_label} · {zone} · {address}</p>
            <p className="small">{problem}</p>
            <div className="stack">
              <button className={`choice ${paymentMode === 'card' ? 'active' : ''}`} onClick={() => setPaymentMode('card')}>
                <strong>{boot.stripe_enabled ? 'Tarjeta' : 'Tarjeta / Demo'}</strong>
                <div className="small muted">{boot.stripe_enabled ? 'Pagas ahora y el cobro queda protegido.' : 'Modo piloto: el pago demo se retiene en garantía.'}</div>
              </button>
              <button className={`choice ${paymentMode === 'pilot_transfer' ? 'active' : ''}`} onClick={() => setPaymentMode('pilot_transfer')}>
                <strong>Transferencia al finalizar</strong>
                <div className="small muted">Pedido real del piloto. El operador confirma el SPEI.</div>
              </button>
              <button className={`choice ${paymentMode === 'pilot_cash' ? 'active' : ''}`} onClick={() => setPaymentMode('pilot_cash')}>
                <strong>Efectivo al finalizar</strong>
                <div className="small muted">Pagas cuando el trabajo quede listo en tu domicilio.</div>
              </button>
            </div>
            <label className="legal-check">
              <input type="checkbox" checked={legalAccepted} onChange={(e) => setLegalAccepted(e.target.checked)} />
              <span>
                Acepto los <Link to="/terminos">Términos y Condiciones</Link>, el <Link to="/privacidad">Aviso de Privacidad</Link> y la <Link to="/garantia">Política de Garantía de 30 días</Link>
              </span>
            </label>
            <button className="btn block xl" disabled={busy || !legalAccepted} onClick={() => run(submitBooking)}>
              {busy ? 'Buscando plomero…' : 'Pedir plomero ahora'}
            </button>
            <button className="btn ghost block" onClick={() => setStep(1)}>Atrás</button>
          </section>
        )}
      </main>
    );
  }

  if (job) {
    return (
      <main className="page uber-page">
        <button className="btn ghost" onClick={() => { setJob(null); setParams({}); loadJobs(); }}>Volver</button>
        {error ? <p className="error">{error}</p> : null}
        <LiveTrack
          job={job}
          messages={messages}
          chatText={chatText}
          setChatText={setChatText}
          chatOpen={chatOpen}
          setChatOpen={setChatOpen}
          stars={stars}
          setStars={setStars}
          comment={comment}
          setComment={setComment}
          cancelReason={cancelReason}
          setCancelReason={setCancelReason}
          showCancel={showCancel}
          setShowCancel={setShowCancel}
          busy={busy}
          onSend={() => run(async () => {
            await api(`/api/jobs/${job.id}/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'customer', body: chatText }),
              ...authOpts(job.id),
            });
            setChatText('');
            setMessages(await api(`/api/jobs/${job.id}/messages`, authOpts(job.id)));
          })}
          onConfirm={() => run(async () => { setJob(await api(`/api/jobs/${job.id}/confirm`, { method: 'POST', ...authOpts(job.id) })); await loadJobs(); })}
          onDispute={(reason) => run(async () => {
            setJob(await api(`/api/jobs/${job.id}/dispute`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reason }),
              ...authOpts(job.id),
            }));
          })}
          onCancel={() => run(async () => {
            setJob(await api(`/api/jobs/${job.id}/cancel`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reason: cancelReason }),
              ...authOpts(job.id),
            }));
            toast.success('Pedido cancelado.');
            await loadJobs();
          })}
          onPayChange={(id) => run(async () => { setJob(await api(`/api/change-orders/${id}/pay-demo`, { method: 'POST', ...authOpts(job.id) })); })}
          onRejectChange={(id) => run(async () => { setJob(await api(`/api/change-orders/${id}/reject`, { method: 'POST', ...authOpts(job.id) })); })}
          onReview={() => run(async () => {
            setJob(await api(`/api/jobs/${job.id}/reviews`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'customer', stars, comment }),
              ...authOpts(job.id),
            }));
          })}
        />
      </main>
    );
  }

  return (
    <main className="page uber-page">
      {activeJob ? (
        <button className="active-banner" onClick={() => openJob(activeJob.id)}>
          <span>Tu pedido activo</span>
          <strong>{STATUS_LABEL[activeJob.status] || activeJob.status}</strong>
        </button>
      ) : null}

      <section className="uber-hero">
        <p className="eyebrow">Querétaro · ahora</p>
        <h1>Pide un plomero como pides un viaje</h1>
        <p>Precio cerrado, plomero verificado y seguimiento en vivo hasta tu puerta.</p>
        <button className="btn block xl" onClick={startWizard}>Pedir plomero</button>
      </section>

      <div className="quick-row">
        <button className="choice" onClick={() => setShowTrack((value) => !value)}>Seguir mi pedido</button>
        <button className="choice" onClick={startWizard}>Nuevo servicio</button>
      </div>

      {showTrack ? (
        <section className="card stack">
          <h2>Seguir mi pedido</h2>
          <p className="small muted">Entra con el folio y el teléfono de 10 dígitos. Puedes abrirlo en otro celular sin cerrar la primera sesión.</p>
          <label>Folio<input value={trackFolio} onChange={(e) => setTrackFolio(e.target.value.toUpperCase())} placeholder="R24-GAR-XXXX" /></label>
          <label>Teléfono a 10 dígitos<input value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} placeholder="442 123 4567" inputMode="tel" /></label>
          <button className="btn secondary block" disabled={busy} onClick={() => run(lookupFolio)}>{busy ? 'Buscando…' : 'Ver mi pedido'}</button>
        </section>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      <section className="card">
        <h2>Servicios con precio cerrado</h2>
        <div className="service-grid compact">
          {boot.services.slice(0, 6).map((service) => (
            <button key={service.id} className="service-card" onClick={() => { setServiceId(service.id); startWizard(); }}>
              <strong>{service.name}</strong>
              <span className="price-sm">{mxn(service.price_mxn)}</span>
              <span className="small muted">{service.eta_label}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginTop: 12 }}>
        <h2>Mis pedidos</h2>
        <p className="small muted">{session?.authenticated ? `Hola${session.customer?.name ? `, ${session.customer.name}` : ''}. Aquí ves solo tus pedidos.` : 'Cuando pidas un plomero, tus pedidos quedan ligados a tu teléfono.'}</p>
        {jobsLoading ? <LoadingState label="Cargando tus pedidos…" /> : null}
        {!jobsLoading && jobs.length === 0 ? <p className="muted">Todavía no hay pedidos en este teléfono.</p> : null}
        <div className="stack">
          {jobs.map((item) => (
            <button key={item.id} className="choice" onClick={() => openJob(item.id)}>
              <div className="spread">
                <strong>{item.service_name || item.problem_text || 'Pedido en curso'}</strong>
                <span className="badge navy">{STATUS_LABEL[item.status] || item.status}</span>
              </div>
              <div className="small muted">{item.warranty_folio || 'Sin folio'} · {item.zone} · {item.total_mxn ? mxn(item.total_mxn) : 'Por cotizar'}</div>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function LiveTrack({
  job, messages, chatText, setChatText, chatOpen, setChatOpen, stars, setStars, comment, setComment,
  cancelReason, setCancelReason, showCancel, setShowCancel, busy, onSend, onConfirm, onDispute, onCancel,
  onPayChange, onRejectChange, onReview,
}) {
  const [dispute, setDispute] = useState('');
  const customerReview = job.reviews?.find((r) => r.from_role === 'customer');
  const pendingChange = job.change_orders?.find((order) => order.status === 'pending');
  const canCancel = !['completed', 'released', 'cancelled'].includes(job.status);
  const stepIndex = trackStepIndex(job.status);
  const shareHref = job.warranty_folio ? whatsappShareUrl(jobShareText(job)) : null;

  return (
    <div className="stack live-track" style={{ marginTop: 12 }}>
      <section className="live-hero">
        <p className="eyebrow">Seguimiento en vivo</p>
        <h1>{STATUS_LABEL[job.status] || job.status}</h1>
        <p>{job.service_name || 'Tu servicio'} · {job.zone}</p>
        {job.warranty_folio ? <div className="folio-chip">{job.warranty_folio}</div> : null}
        {job.status === 'lead' ? <p>Recibimos tu solicitud. El operador la está convirtiendo en pedido.</p> : null}
      </section>

      {['paid_searching', 'accepted', 'en_route', 'on_site', 'awaiting_change_order', 'completed', 'released'].includes(job.status) ? (
        <ol className="stepper">
          {TRACK_STEPS.map((item, index) => (
            <li key={item.id} className={index <= stepIndex ? 'on' : ''}>
              <i />
              <span>{item.label}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {job.status === 'paid_searching' ? (
        <section className="card pulse-card">
          <div className="pulse-dot" />
          <div>
            <h3>Buscando plomero cercano</h3>
            <p className="muted">Esta pantalla se actualiza sola. En cuanto alguien acepte, verás su ficha.</p>
          </div>
        </section>
      ) : null}

      {job.plumber ? (
        <section className="card plumber-card uber-plumber">
          <img src={job.plumber.photo_url} alt={job.plumber.name} />
          <div>
            <strong>{job.plumber.name}</strong>
            <div className="small muted">{Number(job.plumber.rating_avg || 5).toFixed(1)} ★ · {job.plumber.jobs_completed} trabajos</div>
            <div className="small">{job.plumber.verification === 'verified' ? 'Plomero verificado' : job.plumber.verification}</div>
            <div className="small muted">{job.status === 'en_route' ? `Llega en ${job.eta_minutes || job.plumber.eta_minutes || '—'} min` : STATUS_LABEL[job.status]}</div>
          </div>
        </section>
      ) : null}

      <div className="action-row">
        {job.chat_unlocked ? <button className="btn secondary" onClick={() => setChatOpen((value) => !value)}>Chat</button> : null}
        {shareHref ? (
          <a className="btn whatsapp-share" href={shareHref} target="_blank" rel="noreferrer">Compartir folio por WhatsApp</a>
        ) : null}
        {canCancel ? <button className="btn ghost" onClick={() => setShowCancel((value) => !value)}>Cancelar</button> : null}
      </div>
      {job.warranty_folio ? <p className="small muted track-url">Enlace de seguimiento: {trackingUrl(job.warranty_folio)}</p> : null}

      {pendingChange ? (
        <section className="card stack alert-card">
          <h3>Hay un adicional por aprobar</h3>
          {pendingChange.items.map((item) => <div key={item.concept} className="spread"><span>{item.concept}</span><strong>{mxn(item.amount_mxn)}</strong></div>)}
          <div className="price">{mxn(pendingChange.total_mxn)}</div>
          {pendingChange.photo_url ? <img src={pendingChange.photo_url} alt="Foto del adicional" /> : null}
          <button className="btn block xl" disabled={busy} onClick={() => onPayChange(pendingChange.id)}>Aprobar y pagar adicional</button>
          <button className="btn ghost block" disabled={busy} onClick={() => onRejectChange(pendingChange.id)}>Rechazar adicional</button>
        </section>
      ) : null}

      {chatOpen && job.chat_unlocked ? (
        <section className="card stack">
          <h3>Chat protegido</h3>
          <p className="small muted">No compartimos teléfonos. Si alguien pide un número, el mensaje se oculta.</p>
          <div className="chat">
            {messages.map((message) => (
              <div key={message.id} className={`bubble ${message.sender_role === 'customer' ? 'me' : message.sender_role === 'system' ? 'system' : ''}`}>{message.body}</div>
            ))}
          </div>
          <div className="row">
            <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Escribe un mensaje" />
            <button className="btn" disabled={busy} onClick={onSend}>Enviar</button>
          </div>
        </section>
      ) : null}

      {job.status === 'completed' && job.dispute_status !== 'open' ? (
        <section className="card stack alert-card">
          <h3>La foto de cierre ya está lista</h3>
          <p>Revisa el trabajo y confírmalo para cerrar el pedido.</p>
          <div className="photos">
            {(job.photos || []).filter((photo) => photo.kind === 'completion').map((photo) => <img key={photo.id} src={photo.url} alt="Foto de cierre" />)}
          </div>
          <button className="btn block xl" disabled={busy} onClick={onConfirm}>Confirmar trabajo terminado</button>
          <textarea value={dispute} onChange={(e) => setDispute(e.target.value)} placeholder="Si algo salió mal, cuéntanos" />
          <button className="btn ghost block" disabled={busy} onClick={() => onDispute(dispute)}>Abrir disputa</button>
        </section>
      ) : null}

      {['completed', 'released'].includes(job.status) && !customerReview ? (
        <section className="card stack">
          <h3>Califica al plomero</h3>
          <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentario opcional" />
          <button className="btn block" disabled={busy} onClick={onReview}>Enviar calificación</button>
        </section>
      ) : null}

      {job.warranty_folio && ['released', 'completed'].includes(job.status) ? (
        <section className="warranty">
          <img src="/logo-repara24.jpg" alt="Repara24" />
          <div className="small">Garantía digital de 30 días</div>
          <div className="folio">{job.warranty_folio}</div>
          <p>PLOMERÍA DE CONFIANZA</p>
          <p className="small">{job.warranty_until ? `Vigente hasta ${new Date(job.warranty_until).toLocaleDateString('es-MX')}` : 'Se activa al confirmar el trabajo y cubre 30 días.'}</p>
        </section>
      ) : null}

      <section className="card">
        <div className="spread">
          <h2>{job.service_name || 'Tu servicio'}</h2>
          <span className="badge">{STATUS_LABEL[job.status] || job.status}</span>
        </div>
        <p>{job.problem_text}</p>
        <p className="muted">{job.address} · {job.zone}</p>
        {job.total_mxn ? <div className="price">{mxn(job.total_mxn)}</div> : null}
        <p className="small">Pago: {job.payment_label || job.payment_status}</p>
        {job.status === 'cancelled' ? <p className="muted">Este pedido se canceló.</p> : null}
        <div className="photos">
          {(job.photos || []).map((photo) => <img key={photo.id} src={photo.url} alt="Foto del servicio" />)}
        </div>
      </section>

      {showCancel && canCancel ? (
        <section className="card stack danger-zone">
          <h3>Cancelar pedido</h3>
          <p className="small muted">Puedes cancelar antes de confirmar el trabajo.</p>
          <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Motivo opcional" />
          <button className="btn danger block" disabled={busy} onClick={onCancel}>Cancelar pedido</button>
        </section>
      ) : null}
    </div>
  );
}
