import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, mxn, nextDays, STATUS_LABEL, WINDOWS, whatsappShareUrl } from './api.js';
import MapView from './MapView.jsx';
import { LoadingState, useToast } from './Toast.jsx';

const STEPS = ['Tus datos', 'Ubicación', 'Problema', 'Diagnóstico', 'Foto', 'Horario', 'Pago'];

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

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [trackFolio, setTrackFolio] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [lat, setLat] = useState(boot.map_center.lat);
  const [lng, setLng] = useState(boot.map_center.lng);
  const [address, setAddress] = useState('');
  const [refs, setRefs] = useState('');
  const [problem, setProblem] = useState('');
  const [diagnostic, setDiagnostic] = useState(null);
  const [answers, setAnswers] = useState({});
  const [photoFile, setPhotoFile] = useState(null);
  const [date, setDate] = useState(nextDays()[0].iso);
  const [windowSlot, setWindowSlot] = useState(WINDOWS[0]);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [cancelReason, setCancelReason] = useState('');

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
      return;
    }
    const list = await api('/api/jobs?role=customer');
    setJobs(list);
    setJobsLoading(false);
  }

  async function refreshJob(id) {
    const next = await api(`/api/jobs/${id}?role=customer`, authOpts(id));
    setJob(next);
    if (next.chat_unlocked) setMessages(await api(`/api/jobs/${id}/messages`, authOpts(id)));
    return next;
  }

  async function resumeDraft(next) {
    setJob(next);
    setWizard(true);
    setParams({ job: next.id });
    setAddress(next.address || '');
    setRefs(next.address_refs || '');
    setProblem(next.problem_text || '');
    if (next.lat) setLat(next.lat);
    if (next.lng) setLng(next.lng);
    if (!next.problem_text) {
      setStep(2);
      return;
    }
    if (!next.diagnostic?.answers?.length) {
      const result = next.diagnostic?.questions?.length
        ? { diagnostic: next.diagnostic }
        : await api(`/api/jobs/${next.id}/diagnose`, { method: 'POST', ...authOpts(next.id) });
      setDiagnostic(result.diagnostic);
      setStep(3);
      return;
    }
    setDiagnostic(next.diagnostic);
    const hasPhoto = (next.photos || []).some((photo) => photo.kind === 'problem');
    if (!hasPhoto) {
      setStep(4);
      return;
    }
    if (!next.schedule_date || next.status === 'draft') {
      setStep(5);
      return;
    }
    setStep(6);
  }

  async function openJob(id) {
    const next = await refreshJob(id);
    setParams({ job: id });
    if (['draft', 'quoted', 'awaiting_payment'].includes(next.status) && next.payment_status === 'none') {
      await resumeDraft(next);
      return;
    }
    setWizard(false);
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
    if (token && id) {
      rememberToken(id, token);
      setJobToken(token);
    }
    if (id) openJob(id).catch((err) => {
      setError(err.message);
      toast.error(err.message);
    });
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
    setDiagnostic(null);
    setAnswers({});
    setPhotoFile(null);
    setProblem('');
    setParams({});
  }

  async function saveContact() {
    if (customerName.trim().length < 2) throw new Error('Escribe tu nombre.');
    if (customerPhone.replace(/\D/g, '').slice(-10).length !== 10) throw new Error('Escribe tu teléfono a 10 dígitos.');
    setStep(1);
  }

  async function saveLocation() {
    const created = await api('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: customerName,
        customer_phone: customerPhone,
        lat,
        lng,
        address,
        address_refs: refs,
      }),
    });
    rememberToken(created.id, created.access_token);
    setJobToken(created.access_token || '');
    setJob(created);
    setSession({ authenticated: true, customer: { name: customerName } });
    setParams({ job: created.id });
    setStep(2);
  }

  async function saveProblem() {
    await api(`/api/jobs/${job.id}/problem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problem_text: problem }),
      ...authOpts(job.id),
    });
    const result = await api(`/api/jobs/${job.id}/diagnose`, { method: 'POST', ...authOpts(job.id) });
    setDiagnostic(result.diagnostic);
    setStep(3);
  }

  async function saveAnswers() {
    const payload = diagnostic.questions.map((q) => ({ question: q.text, answer: answers[q.id] }));
    if (payload.some((item) => !item.answer)) throw new Error('Contesta todas las preguntas.');
    await api(`/api/jobs/${job.id}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: payload }),
      ...authOpts(job.id),
    });
    setStep(4);
  }

  async function savePhoto() {
    if (!photoFile) throw new Error('La foto del problema es obligatoria.');
    const form = new FormData();
    form.append('photo', photoFile);
    form.append('kind', 'problem');
    await api(`/api/jobs/${job.id}/photos`, { method: 'POST', body: form, ...authOpts(job.id) });
    setStep(5);
  }

  async function saveSchedule() {
    const result = await api(`/api/jobs/${job.id}/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schedule_date: date, schedule_window: windowSlot }),
      ...authOpts(job.id),
    });
    setJob(result.job);
    setStep(6);
  }

  async function pay() {
    if (boot.stripe_enabled) {
      const checkout = await api(`/api/jobs/${job.id}/checkout`, { method: 'POST', ...authOpts(job.id) });
      if (checkout.url) {
        window.location.href = checkout.url;
        return;
      }
    }
    const paid = await api(`/api/jobs/${job.id}/pay-demo`, { method: 'POST', ...authOpts(job.id) });
    setJob(paid);
    setWizard(false);
    toast.success(`Pago retenido. Folio ${paid.warranty_folio}.`);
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
    toast.success('Listo, ya puedes ver tus servicios.');
  }

  const days = useMemo(() => nextDays(), []);

  if (wizard) {
    return (
      <main className="page">
        <div className="steps">{STEPS.map((label, index) => <span key={label} className={index <= step ? 'on' : ''} />)}</div>
        <p className="small muted">Paso {step + 1} de {STEPS.length}: {STEPS[step]}</p>
        {busy ? <LoadingState label="Guardando tu solicitud…" /> : null}
        {error ? <p className="error">{error}</p> : null}

        {step === 0 && (
          <section className="card stack">
            <h2>¿Cómo te contactamos?</h2>
            <p className="muted">Usamos tu nombre y teléfono solo para este servicio. Nadie más ve tus datos.</p>
            <label>Nombre<input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Ej. Mariana López" autoComplete="name" /></label>
            <label>Teléfono a 10 dígitos<input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="442 123 4567" inputMode="tel" autoComplete="tel" /></label>
            <button className="btn block" disabled={busy} onClick={() => run(saveContact)}>{busy ? 'Guardando…' : 'Continuar'}</button>
          </section>
        )}

        {step === 1 && (
          <section className="card stack">
            <h2>¿Dónde es el servicio?</h2>
            <p className="muted">Toca el mapa para dejar el pin. El piloto arranca en Zibatá, Querétaro.</p>
            <MapView marker={[lat, lng]} onPick={(nextLat, nextLng) => { setLat(nextLat); setLng(nextLng); }} />
            <label>Calle y número<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ej. Circuito Universidades 120" /></label>
            <label>Referencias<input value={refs} onChange={(e) => setRefs(e.target.value)} placeholder="Portón, torre, color de casa" /></label>
            <button className="btn block" disabled={busy} onClick={() => run(saveLocation)}>{busy ? 'Guardando…' : 'Continuar'}</button>
          </section>
        )}

        {step === 2 && (
          <section className="card stack">
            <h2>¿Qué pasó?</h2>
            <textarea value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="Ej. El WC no baja y el agua ya se está saliendo." />
            <button className="btn block" disabled={busy} onClick={() => run(saveProblem)}>{busy ? 'Diagnosticando…' : 'Pedir diagnóstico'}</button>
          </section>
        )}

        {step === 3 && diagnostic && (
          <section className="card stack">
            <h2>{diagnostic.category_label}</h2>
            <p>{diagnostic.summary}</p>
            <p className="small muted">{diagnostic.source === 'motor_local' ? 'Diagnóstico con el motor local de plomería.' : 'Diagnóstico con IA.'}</p>
            {diagnostic.questions.map((q) => (
              <div key={q.id} className="stack">
                <strong>{q.text}</strong>
                {(q.options || []).map((option) => (
                  <button key={option} className={`choice ${answers[q.id] === option ? 'active' : ''}`} onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: option }))}>{option}</button>
                ))}
                {!q.options ? <input value={answers[q.id] || ''} onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))} /> : null}
              </div>
            ))}
            <button className="btn block" disabled={busy} onClick={() => run(saveAnswers)}>Continuar</button>
          </section>
        )}

        {step === 4 && (
          <section className="card stack">
            <h2>Foto del problema</h2>
            <p className="muted">Necesitamos al menos una foto. El plomero la ve antes de aceptar.</p>
            <label className="btn ghost block file-pick">
              Tomar o elegir foto
              <input type="file" accept="image/*" capture="environment" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
            </label>
            {photoFile ? <p className="ok">{photoFile.name}</p> : <p className="small muted">Todavía no hay foto.</p>}
            <button className="btn block" disabled={busy} onClick={() => run(savePhoto)}>Subir foto</button>
          </section>
        )}

        {step === 5 && (
          <section className="card stack">
            <h2>¿Cuándo te queda bien?</h2>
            <div className="row">
              {days.map((day) => (
                <button key={day.iso} className={`choice ${date === day.iso ? 'active' : ''}`} onClick={() => setDate(day.iso)}>{day.label}</button>
              ))}
            </div>
            <div className="stack">
              {WINDOWS.map((slot) => (
                <button key={slot} className={`choice ${windowSlot === slot ? 'active' : ''}`} onClick={() => setWindowSlot(slot)}>{slot}</button>
              ))}
            </div>
            <button className="btn block" disabled={busy} onClick={() => run(saveSchedule)}>Ver cotización</button>
          </section>
        )}

        {step === 6 && job && (
          <section className="card stack">
            <span className="badge">{job.pricing_tier === 'diagnostic' ? 'Nivel 2 · Diagnóstico pagado' : 'Nivel 1 · Precio fijo'}</span>
            <h2>{job.service_name}</h2>
            <div className="price">{mxn(job.total_mxn)}</div>
            <p>{job.diagnostic?.quote_reason}</p>
            {job.pricing_tier === 'diagnostic' ? <p className="muted">Si apruebas la reparación, los $350 de la visita se abonan al trabajo.</p> : null}
            <p className="muted">El pago queda retenido en garantía. Se libera al plomero cuando confirmas que el trabajo terminó, o a las 24 horas si no hay disputa.</p>
            {boot.stripe_enabled ? <button className="btn block" disabled={busy} onClick={() => run(pay)}>Pagar con tarjeta</button> : null}
            <button className="btn block" disabled={busy} onClick={() => run(async () => {
              const paid = await api(`/api/jobs/${job.id}/pay-demo`, { method: 'POST', ...authOpts(job.id) });
              setJob(paid);
              setWizard(false);
              toast.success(`Pago retenido. Folio ${paid.warranty_folio}.`);
              await loadJobs();
            })}>{busy ? 'Procesando pago…' : 'Pagar ahora (Modo Piloto / Demo)'}</button>
          </section>
        )}

        <button className="btn ghost block" onClick={() => setWizard(false)}>Salir</button>
      </main>
    );
  }

  if (job) {
    return (
      <main className="page">
        <button className="btn ghost" onClick={() => { setJob(null); setParams({}); loadJobs(); }}>Volver</button>
        {busy ? <LoadingState label="Actualizando tu servicio…" /> : null}
        {error ? <p className="error">{error}</p> : null}
        <JobDetail
          job={job}
          messages={messages}
          chatText={chatText}
          setChatText={setChatText}
          stars={stars}
          setStars={setStars}
          comment={comment}
          setComment={setComment}
          busy={busy}
          cancelReason={cancelReason}
          setCancelReason={setCancelReason}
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
            toast.success('Servicio cancelado.');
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
    <main className="page">
      <section className="hero">
        <img src="/logo-repara24.jpg" alt="Repara24, plomería de confianza" />
        <div className="hero-copy">
          <p className="eyebrow">Piloto en Querétaro</p>
          <h1>Plomería de confianza, a domicilio</h1>
          <p>Cuéntanos qué pasó, te damos precio cerrado en pesos y un plomero verificado llega con el pago protegido.</p>
          <button className="btn" onClick={startWizard}>Pedir un plomero</button>
        </div>
      </section>
      <div className="stamps">
        <div className="stamp"><div><strong>Garantía 30 días</strong><span>Folio digital</span></div></div>
        <div className="stamp"><div><strong>Precio cerrado</strong><span>En pesos</span></div></div>
        <div className="stamp"><div><strong>Pago protegido</strong><span>En garantía</span></div></div>
        <div className="stamp"><div><strong>Plomeros verificados</strong><span>En Querétaro</span></div></div>
      </div>
      <div className="steps-story">
        <article className="step-card"><b>01</b><h3>Cuéntanos</h3><p>Ubicación, el problema, unas preguntas y una foto.</p></article>
        <article className="step-card"><b>02</b><h3>Precio cerrado</h3><p>Catálogo fijo o visita de diagnóstico de $350 MXN.</p></article>
        <article className="step-card"><b>03</b><h3>Plomero en camino</h3><p>Acepta, te escribe por el chat y el pago se libera al final.</p></article>
      </div>
      <section className="promise">
        <h2>La promesa Repara24</h2>
        <p>Llegamos con oficio, te hablamos claro y no soltamos el pago hasta que confirmes que el trabajo quedó bien.</p>
      </section>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn block" onClick={startWizard}>Pedir un plomero</button>
      <section className="card" style={{ marginTop: 12 }}>
        <h2>Seguir mi servicio</h2>
        <p className="small muted">Si ya pagaste, entra con el folio de garantía y el teléfono que usaste al pedir el plomero.</p>
        <div className="stack">
          <label>Folio<input value={trackFolio} onChange={(e) => setTrackFolio(e.target.value.toUpperCase())} placeholder="R24-GAR-XXXX" /></label>
          <label>Teléfono a 10 dígitos<input value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} placeholder="442 123 4567" inputMode="tel" /></label>
          <button className="btn secondary block" disabled={busy} onClick={() => run(lookupFolio)}>{busy ? 'Buscando…' : 'Ver mi servicio'}</button>
        </div>
      </section>
      <section className="card" style={{ marginTop: 12 }}>
        <h2>Mis servicios</h2>
        <p className="small muted">{session?.authenticated ? `Hola${session.customer?.name ? `, ${session.customer.name}` : ''}. Aquí ves solo tus solicitudes.` : 'Cuando pidas un plomero, tus servicios quedan ligados a tu teléfono.'}</p>
        {jobsLoading ? <LoadingState label="Cargando tus servicios…" /> : null}
        {!jobsLoading && jobs.length === 0 ? <p className="muted">Todavía no hay servicios en este teléfono.</p> : null}
        <div className="stack">
          {jobs.map((item) => (
            <button key={item.id} className="choice" onClick={() => openJob(item.id)}>
              <div className="spread">
                <strong>{item.service_name || item.problem_text || 'Solicitud en curso'}</strong>
                <span className="badge navy">{STATUS_LABEL[item.status] || item.status}</span>
              </div>
              <div className="small muted">{item.zone} · {item.total_mxn ? mxn(item.total_mxn) : 'Sin cotizar'}</div>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function JobDetail({ job, messages, chatText, setChatText, stars, setStars, comment, setComment, cancelReason, setCancelReason, busy, onSend, onConfirm, onDispute, onCancel, onPayChange, onRejectChange, onReview }) {
  const [dispute, setDispute] = useState('');
  const customerReview = job.reviews?.find((r) => r.from_role === 'customer');
  const pendingChange = job.change_orders?.find((order) => order.status === 'pending');
  const canCancel = !['completed', 'released', 'cancelled'].includes(job.status);

  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <section className="card">
        <div className="spread">
          <h2>{job.service_name || 'Tu servicio'}</h2>
          <span className="badge">{STATUS_LABEL[job.status] || job.status}</span>
        </div>
        <p>{job.problem_text}</p>
        <p className="muted">{job.address} · {job.zone}</p>
        {job.schedule_date ? <p className="muted">{job.schedule_date} · {job.schedule_window}</p> : null}
        {job.total_mxn ? <div className="price">{mxn(job.total_mxn)}</div> : null}
        <p className="small">Pago: {{ none: 'Sin pago', held: 'Retenido en garantía', released: 'Liberado', refunded: 'Reembolsado' }[job.payment_status] || job.payment_status}</p>
        {job.status === 'cancelled' ? <p className="muted">Este servicio se canceló{job.payment_status === 'refunded' ? ' y el pago demo se reembolsó' : ''}.</p> : null}
        <div className="photos">
          {(job.photos || []).map((photo) => <img key={photo.id} src={photo.url} alt="Foto del servicio" />)}
        </div>
      </section>

      {job.warranty_folio && (
        <section className="warranty">
          <img src="/logo-repara24.jpg" alt="Repara24" />
          <div className="small">Garantía digital de 30 días · ligada al pago en la app</div>
          <div className="folio">{job.warranty_folio}</div>
          <p>PLOMERÍA DE CONFIANZA</p>
          <p className="small">{job.warranty_until ? `Vigente hasta ${new Date(job.warranty_until).toLocaleDateString('es-MX')}` : 'Se activa al confirmar el trabajo y cubre 30 días.'}</p>
          <a
            className="btn block whatsapp-share"
            href={whatsappShareUrl(`Repara24 · Folio ${job.warranty_folio}\n${job.service_name || 'Servicio de plomería'} en ${job.zone || 'Querétaro'}\nGuarda este folio para tu garantía de 30 días.`)}
            target="_blank"
            rel="noreferrer"
          >
            Compartir folio por WhatsApp
          </a>
        </section>
      )}

      {job.status === 'paid_searching' && (
        <section className="card">
          <h3>Buscando plomero cerca de ti</h3>
          <p className="muted">En cuanto un plomero verificado acepte, verás su ficha y el chat.</p>
        </section>
      )}

      {job.plumber && (
        <section className="card plumber-card">
          <img src={job.plumber.photo_url} alt={job.plumber.name} />
          <div>
            <strong>{job.plumber.name}</strong>
            <div className="small muted">{job.plumber.rating_avg.toFixed(1)} ★ · {job.plumber.jobs_completed} trabajos · ETA {job.eta_minutes || job.plumber.eta_minutes || '—'} min</div>
            <div className="small">{job.plumber.verification === 'verified' ? 'Plomero verificado' : job.plumber.verification}</div>
          </div>
        </section>
      )}

      {pendingChange && (
        <section className="card stack">
          <h3>Orden de adicional</h3>
          {pendingChange.items.map((item) => <div key={item.concept} className="spread"><span>{item.concept}</span><strong>{mxn(item.amount_mxn)}</strong></div>)}
          <div className="price">{mxn(pendingChange.total_mxn)}</div>
          {pendingChange.photo_url ? <img src={pendingChange.photo_url} alt="Foto del adicional" /> : null}
          <button className="btn block" disabled={busy} onClick={() => onPayChange(pendingChange.id)}>Aprobar y pagar adicional</button>
          <button className="btn ghost block" disabled={busy} onClick={() => onRejectChange(pendingChange.id)}>Rechazar adicional</button>
        </section>
      )}

      {job.chat_unlocked && (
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
      )}

      {job.status === 'completed' && job.dispute_status !== 'open' && (
        <section className="card stack">
          <h3>¿Quedó bien el trabajo?</h3>
          <button className="btn block" disabled={busy} onClick={onConfirm}>Confirmar trabajo terminado</button>
          <textarea value={dispute} onChange={(e) => setDispute(e.target.value)} placeholder="Si algo salió mal, cuéntanos" />
          <button className="btn ghost block" disabled={busy} onClick={() => onDispute(dispute)}>Abrir disputa</button>
        </section>
      )}

      {['completed', 'released'].includes(job.status) && !customerReview && (
        <section className="card stack">
          <h3>Califica al plomero</h3>
          <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentario opcional" />
          <button className="btn block" disabled={busy} onClick={onReview}>Enviar calificación</button>
        </section>
      )}

      {canCancel && (
        <section className="card stack danger-zone">
          <h3>Cancelar servicio</h3>
          <p className="small muted">Puedes cancelar antes de confirmar el trabajo. Si ya pagaste, el modo piloto reembolsa el cobro demo.</p>
          <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Motivo opcional" />
          <button className="btn danger block" disabled={busy} onClick={onCancel}>Cancelar servicio</button>
        </section>
      )}

    </div>
  );
}
