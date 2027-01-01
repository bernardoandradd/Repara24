import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, mapsUrl, mxn, PAYMENT_LABEL, STATUS_LABEL } from './api.js';
import { LoadingState, useToast } from './Toast.jsx';

const ACTIVE_JOB = ['accepted', 'en_route', 'on_site', 'awaiting_change_order'];
const WAITING_JOB = ['completed'];

export default function Plomero({ boot }) {
  const toast = useToast();
  const [session, setSession] = useState(null);
  const [mode, setMode] = useState('login');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [register, setRegister] = useState({
    name: '', phone: '', pin: '', clabe: '', zone: 'Zibatá', bio: '', ine: null, photo: null, legalAccepted: false,
  });
  const [tab, setTab] = useState('radar');
  const [radar, setRadar] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [completion, setCompletion] = useState(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeItems, setChangeItems] = useState([{ concept: '', amount_mxn: '' }]);
  const [changePhoto, setChangePhoto] = useState(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [profile, setProfile] = useState({ name: '', phone: '', clabe: '', radius_km: 10, zone: '', bio: '', pin: '' });

  const plumberId = session?.plumber?.id;
  const plumber = radar?.plumber || session?.plumber;
  const activeJob = useMemo(
    () => (radar?.active_jobs || []).find((job) => ACTIVE_JOB.includes(job.status)) || null,
    [radar]
  );

  async function loadSession() {
    const next = await api('/api/plumbers/session');
    setSession(next);
    return next;
  }

  async function refresh() {
    if (!plumberId) return;
    const [data, me] = await Promise.all([
      api('/api/plumber/radar'),
      api('/api/plumbers/me'),
    ]);
    setRadar({ ...data, plumber: { ...data.plumber, ...me } });
    setProfile({
      name: me.name || '',
      phone: me.phone || '',
      clabe: me.clabe || '',
      radius_km: me.radius_km || 10,
      zone: me.zone || '',
      bio: me.bio || '',
      pin: '',
    });
    const focused = selected?.id || (data.active_jobs || []).find((job) => ACTIVE_JOB.includes(job.status))?.id;
    if (focused) {
      const live = await api(`/api/jobs/${focused}/live?role=plumber`);
      setSelected(live.job);
      if (live.job.chat_unlocked) setMessages(await api(`/api/jobs/${live.job.id}/messages?role=plumber`));
    }
    if (tab === 'wallet') setWallet(await api(`/api/plumber/${plumberId}/wallet`));
  }

  useEffect(() => {
    loadSession().then((next) => {
      if (next?.suspended) {
        setError(next.error || 'Tu cuenta está suspendida. Habla con el operador del piloto.');
      }
    }).catch((err) => {
      setError(err.message);
      toast.error(err.message);
    });
  }, []);

  useEffect(() => {
    if (!session?.authenticated) return undefined;
    setSelected(null);
    refresh().catch((err) => {
      setError(err.message);
      toast.error(err.message);
    });
  }, [session?.authenticated, plumberId]);

  useEffect(() => {
    if (!session?.authenticated) return undefined;
    const timer = setInterval(() => refresh().catch((err) => {
      if (err.status === 401 || err.status === 403) {
        setSession({ authenticated: false, plumber: null });
        setRadar(null);
        setWallet(null);
        setError(err.message);
      }
    }), 2500);
    return () => clearInterval(timer);
  }, [session?.authenticated, selected?.id, tab, plumberId]);

  useEffect(() => {
    if (tab === 'wallet' && plumberId) {
      api(`/api/plumber/${plumberId}/wallet`).then(setWallet).catch((err) => {
        setError(err.message);
        toast.error(err.message);
      });
    }
  }, [tab, plumberId]);

  async function run(action, ok) {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      if (ok) toast.success(ok);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function openJob(id) {
    const live = await api(`/api/jobs/${id}/live?role=plumber`);
    setSelected(live.job);
    setTab('radar');
    if (live.job.chat_unlocked) setMessages(await api(`/api/jobs/${id}/messages?role=plumber`));
  }

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/plumbers/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin }),
      });
      setPin('');
      await loadSession();
      toast.success('Sesión iniciada.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!register.ine) throw new Error('Sube foto de tu INE.');
      if (!register.legalAccepted) throw new Error('Debes aceptar los Términos para Plomeros Independientes, el Aviso de Privacidad y la obligación de Garantía de 30 días.');
      const form = new FormData();
      form.append('name', register.name);
      form.append('phone', register.phone);
      form.append('pin', register.pin);
      form.append('clabe', register.clabe);
      form.append('zone', register.zone);
      form.append('bio', register.bio);
      form.append('lat', boot.map_center.lat);
      form.append('lng', boot.map_center.lng);
      form.append('ine', register.ine);
      if (register.photo) form.append('photo', register.photo);
      form.append('legal_accepted', 'true');
      await api('/api/plumber/register', { method: 'POST', body: form });
      await loadSession();
      toast.success('Registro enviado. El operador revisará tu INE y CLABE.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api('/api/plumbers/logout', { method: 'POST' });
    setRadar(null);
    setWallet(null);
    setSelected(null);
    await loadSession();
    toast.success('Sesión cerrada.');
  }

  if (!session) return <main className="page"><LoadingState label="Revisando tu sesión…" /></main>;

  if (!session.authenticated) {
    return (
      <main className="page uber-page">
        <section className="login-card card stack">
          <p className="eyebrow">App del plomero</p>
          <h1 className="display">{mode === 'login' ? 'Entra y ponte en línea' : 'Regístrate para recibir pedidos'}</h1>
          {mode === 'login' ? (
            <form className="stack" onSubmit={login}>
              <p className="muted">Usa el teléfono de tu perfil y tu PIN de 4 dígitos.</p>
              <label>Teléfono
                <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="442 800 1001" />
              </label>
              <label>PIN de 4 dígitos
                <input className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code" placeholder="••••" maxLength={4} />
              </label>
              {error ? <p className="error">{error}</p> : null}
              <button className="btn block xl" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
              <button type="button" className="btn ghost block" onClick={() => { setMode('register'); setError(''); }}>Quiero registrarme</button>
            </form>
          ) : (
            <form className="stack" onSubmit={submitRegister}>
              <p className="muted">Nombre, teléfono, PIN, CLABE e INE. El operador te verifica y después puedes aceptar trabajos.</p>
              <label>Nombre<input value={register.name} onChange={(e) => setRegister({ ...register, name: e.target.value })} /></label>
              <label>Teléfono<input value={register.phone} onChange={(e) => setRegister({ ...register, phone: e.target.value })} inputMode="tel" /></label>
              <label>PIN de 4 dígitos
                <input className="pin-input" value={register.pin} onChange={(e) => setRegister({ ...register, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" maxLength={4} />
              </label>
              <label>CLABE de 18 dígitos<input value={register.clabe} onChange={(e) => setRegister({ ...register, clabe: e.target.value })} inputMode="numeric" /></label>
              <label>Zona<input value={register.zone} onChange={(e) => setRegister({ ...register, zone: e.target.value })} /></label>
              <label>Presentación<textarea value={register.bio} onChange={(e) => setRegister({ ...register, bio: e.target.value })} /></label>
              <label className="btn ghost block file-pick">Foto de perfil<input type="file" accept="image/*" onChange={(e) => setRegister({ ...register, photo: e.target.files?.[0] || null })} /></label>
              <label className="btn ghost block file-pick">Foto de INE<input type="file" accept="image/*" onChange={(e) => setRegister({ ...register, ine: e.target.files?.[0] || null })} /></label>
              {register.ine ? <p className="ok">{register.ine.name}</p> : null}
              <label className="legal-check">
                <input type="checkbox" checked={register.legalAccepted} onChange={(e) => setRegister({ ...register, legalAccepted: e.target.checked })} />
                <span>
                  Acepto los <Link to="/terminos">Términos para Plomeros Independientes</Link>, el <Link to="/privacidad">Aviso de Privacidad</Link> y la obligación de <Link to="/garantia">Garantía de 30 días</Link>
                </span>
              </label>
              {error ? <p className="error">{error}</p> : null}
              <button className="btn block xl" disabled={busy || !register.legalAccepted}>{busy ? 'Enviando…' : 'Crear mi perfil'}</button>
              <button type="button" className="btn ghost block" onClick={() => { setMode('login'); setError(''); }}>Ya tengo PIN</button>
            </form>
          )}
        </section>
      </main>
    );
  }

  if (!plumber) return <main className="page"><LoadingState label="Cargando perfil…" /></main>;

  const focusedJob = selected && ACTIVE_JOB.includes(selected.status)
    ? selected
    : (!selected && tab === 'radar' ? activeJob : null);

  return (
    <main className="page uber-page">
      <section className="driver-top">
        <div className="spread">
          <div>
            <p className="eyebrow">Plomero Repara24</p>
            <strong>{plumber.name}</strong>
          </div>
          <button className="btn ghost" onClick={logout}>Salir</button>
        </div>
        <div className="toggle">
          <div>
            <strong>{plumber.online ? 'En línea / Disponible' : 'Fuera de línea'}</strong>
            <div className="small">{plumber.online ? 'Estás recibiendo pedidos cercanos.' : 'Ponte en línea para ver el radar.'}</div>
          </div>
          <button
            className={`switch ${plumber.online ? 'on' : ''}`}
            aria-label="Cambiar disponibilidad"
            onClick={() => run(async () => {
              await api(`/api/plumber/${plumberId}/online`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ online: !plumber.online }),
              });
            })}
          >
            <i />
          </button>
        </div>
      </section>

      <div className="tabs">
        <button className={tab === 'radar' ? 'active' : ''} onClick={() => { setTab('radar'); setSelected(null); }}>Radar</button>
        <button className={tab === 'wallet' ? 'active' : ''} onClick={() => setTab('wallet')}>Billetera</button>
        <button className={tab === 'perfil' ? 'active' : ''} onClick={() => setTab('perfil')}>Perfil</button>
      </div>
      {busy ? <LoadingState label="Actualizando…" /> : null}
      {error ? <p className="error">{error}</p> : null}

      {plumber.verification !== 'verified' && (
        <section className="card">
          <h2>Tu perfil está en revisión</h2>
          <p>El operador va a revisar tu INE y tu CLABE. Cuando te verifiquen podrás ponerte en línea y aceptar pedidos.</p>
        </section>
      )}

      {tab === 'radar' && focusedJob && focusedJob.plumber?.id === plumber.id && ACTIVE_JOB.includes(focusedJob.status) ? (
        <ActiveJob
          job={focusedJob}
          messages={messages}
          chatText={chatText}
          setChatText={setChatText}
          chatOpen={chatOpen}
          setChatOpen={setChatOpen}
          completion={completion}
          setCompletion={setCompletion}
          changeOpen={changeOpen}
          setChangeOpen={setChangeOpen}
          changeItems={changeItems}
          setChangeItems={setChangeItems}
          changePhoto={changePhoto}
          setChangePhoto={setChangePhoto}
          stars={stars}
          setStars={setStars}
          comment={comment}
          setComment={setComment}
          busy={busy}
          services={boot.services}
          onStatus={(status) => run(async () => {
            const form = new FormData();
            form.append('status', status);
            if (status === 'completed') {
              if (!completion) throw new Error('Sube la foto del trabajo terminado.');
              form.append('photo', completion);
            }
            const job = await api(`/api/jobs/${focusedJob.id}/status`, { method: 'POST', body: form });
            setSelected(job);
          })}
          onSend={() => run(async () => {
            await api(`/api/jobs/${focusedJob.id}/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'plumber', body: chatText }),
            });
            setChatText('');
            setMessages(await api(`/api/jobs/${focusedJob.id}/messages`));
          })}
          onChangeOrder={() => run(async () => {
            const form = new FormData();
            form.append('items', JSON.stringify(changeItems.map((item) => ({
              concept: item.concept,
              amount_mxn: Number(item.amount_mxn),
              service_id: item.service_id || null,
            }))));
            if (changePhoto) form.append('photo', changePhoto);
            const job = await api(`/api/jobs/${focusedJob.id}/change-orders`, { method: 'POST', body: form });
            setSelected(job);
            setChangeOpen(false);
          })}
          onReview={() => run(async () => {
            const job = await api(`/api/jobs/${focusedJob.id}/reviews`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'plumber', stars, comment }),
            });
            setSelected(job);
          })}
        />
      ) : null}

      {tab === 'radar' && selected && WAITING_JOB.includes(selected.status) ? (
        <section className="card stack">
          <button className="btn ghost" onClick={() => setSelected(null)}>Volver al radar</button>
          <h2>{selected.service_name}</h2>
          <p>El trabajo ya se marcó como terminado. Espera a que el cliente confirme para liberar tu pago.</p>
          <div className="payout">{mxn(selected.plumber_payout_mxn)}</div>
        </section>
      ) : null}

      {tab === 'radar' && selected && selected.status === 'paid_searching' ? (
        <section className="card stack offer-card">
          <button className="btn ghost" onClick={() => setSelected(null)}>Volver al radar</button>
          <p className="eyebrow">{selected.zone}</p>
          <h2>{selected.service_name}</h2>
          <div className="payout">{mxn(selected.plumber_payout_mxn)}</div>
          <p className="small muted">Tu ganancia neta</p>
          <p>{selected.problem_text}</p>
          <p className="muted">{selected.schedule_window || 'Lo antes posible'} · {PAYMENT_LABEL[selected.payment_mode] || selected.payment_label}</p>
          <div className="photos">{(selected.photos || []).map((photo) => <img key={photo.id} src={photo.url} alt="Foto del problema" />)}</div>
          <button className="btn block xl" disabled={busy || !plumber.online} onClick={() => run(async () => {
            const job = await api(`/api/jobs/${selected.id}/accept`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ plumber_id: plumberId }),
            });
            setSelected(job);
          }, 'Trabajo aceptado.')}>Aceptar trabajo</button>
        </section>
      ) : null}

      {tab === 'radar' && !focusedJob && !(selected && selected.status === 'paid_searching') && (
        <>
          {(radar?.active_jobs || []).filter((job) => WAITING_JOB.includes(job.status)).map((job) => (
            <button key={job.id} className="choice" onClick={() => openJob(job.id)}>
              <div className="spread">
                <strong>{job.service_name}</strong>
                <span className="badge navy">{STATUS_LABEL[job.status]}</span>
              </div>
              <div className="small muted">Esperando a que el cliente confirme. Mientras tanto puedes seguir viendo el radar.</div>
            </button>
          ))}
          <section className="stack">
            <div className="spread">
              <h2>Radar de pedidos</h2>
              <span className="badge navy">{(radar?.open_jobs || []).length} cerca</span>
            </div>
            {(radar?.open_jobs || []).length === 0 ? <p className="muted">No hay pedidos abiertos en tu radio ahora. Esta lista se actualiza sola.</p> : null}
            {(radar?.open_jobs || []).map((job) => (
              <article key={job.id} className="card radar-card">
                <div className="spread">
                  <div>
                    <p className="eyebrow">{job.zone}</p>
                    <h3>{job.service_name}</h3>
                  </div>
                  <div className="payout">{mxn(job.plumber_payout_mxn)}</div>
                </div>
                <p className="small muted">{job.schedule_window || 'Lo antes posible'} · {PAYMENT_LABEL[job.payment_mode] || job.payment_label || 'Pago protegido'}</p>
                <button className="btn block xl" disabled={busy || !plumber.online} onClick={() => run(async () => {
                  const accepted = await api(`/api/jobs/${job.id}/accept`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ plumber_id: plumberId }),
                  });
                  setSelected(accepted);
                }, 'Trabajo aceptado.')}>Aceptar trabajo</button>
              </article>
            ))}
          </section>
          <section className="card stack">
            <h2>Historial reciente</h2>
            {(radar?.active_jobs || []).filter((job) => !ACTIVE_JOB.includes(job.status)).map((job) => (
              <button key={job.id} className="choice" onClick={() => openJob(job.id)}>
                <div className="spread">
                  <strong>{job.service_name}</strong>
                  <span className="badge navy">{STATUS_LABEL[job.status]}</span>
                </div>
              </button>
            ))}
          </section>
        </>
      )}

      {tab === 'wallet' && wallet && (
        <section className="stack">
          <div className="grid-2">
            <article className="card"><p className="eyebrow">Ganado retenido</p><div className="price">{mxn(wallet.held_mxn)}</div><p className="small muted">En curso, hasta que el cliente confirme.</p></article>
            <article className="card"><p className="eyebrow">SPEI pendiente</p><div className="price">{mxn(wallet.ready_mxn)}</div><p className="small muted">Saldo liberado. El operador lo deposita a tu CLABE.</p></article>
          </div>
          <article className="card"><p className="eyebrow">Pagado</p><div className="price">{mxn(wallet.paid_mxn)}</div></article>
          <section className="card">
            <h2>Historial</h2>
            {wallet.payouts.length === 0 ? <p className="muted">Todavía no hay pagos SPEI.</p> : null}
            {wallet.payouts.map((payout) => (
              <div key={payout.id} className="spread" style={{ padding: '8px 0', borderBottom: '1px solid #eadfce' }}>
                <span>{mxn(payout.amount_mxn)}</span>
                <span className="badge navy">{payout.status === 'paid' ? `SPEI ${payout.spei_reference}` : 'Listo para SPEI'}</span>
              </div>
            ))}
          </section>
        </section>
      )}

      {tab === 'perfil' && (
        <section className="card stack">
          <h2>Perfil y cobro</h2>
          <label>Nombre<input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
          <label>Teléfono<input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} inputMode="tel" /></label>
          <label>CLABE de 18 dígitos<input value={profile.clabe} onChange={(e) => setProfile({ ...profile, clabe: e.target.value })} inputMode="numeric" /></label>
          <label>Nuevo PIN de 4 dígitos<input className="pin-input" value={profile.pin} onChange={(e) => setProfile({ ...profile, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" maxLength={4} placeholder="Opcional" /></label>
          <label>Radio de servicio (km)<input type="number" value={profile.radius_km} onChange={(e) => setProfile({ ...profile, radius_km: e.target.value })} /></label>
          <label>Zona<input value={profile.zone} onChange={(e) => setProfile({ ...profile, zone: e.target.value })} /></label>
          <label>Presentación<textarea value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} /></label>
          <label className="btn ghost block file-pick">Subir foto de perfil<input type="file" accept="image/*" onChange={(e) => setProfile({ ...profile, photo: e.target.files?.[0] })} /></label>
          <label className="btn ghost block file-pick">Subir INE o identificación<input type="file" accept="image/*" onChange={(e) => setProfile({ ...profile, ine: e.target.files?.[0] })} /></label>
          {plumber.ine_url ? <img src={plumber.ine_url} alt="INE cargada" style={{ maxHeight: 140, borderRadius: 12 }} /> : null}
          <button className="btn block" disabled={busy} onClick={() => run(async () => {
            const form = new FormData();
            Object.entries(profile).forEach(([key, value]) => {
              if (key === 'pin' && !value) return;
              if (value) form.append(key, value);
            });
            await api(`/api/plumber/${plumberId}`, { method: 'PATCH', body: form });
          })}>{busy ? 'Guardando…' : 'Guardar perfil'}</button>
        </section>
      )}
    </main>
  );
}

function ActiveJob({
  job, messages, chatText, setChatText, chatOpen, setChatOpen, completion, setCompletion,
  changeOpen, setChangeOpen, changeItems, setChangeItems, changePhoto, setChangePhoto,
  stars, setStars, comment, setComment, busy, services, onStatus, onSend, onChangeOrder, onReview,
}) {
  const plumberReview = job.reviews?.find((r) => r.from_role === 'plumber');
  const nextCta = job.status === 'accepted'
    ? { label: 'Voy en camino', status: 'en_route' }
    : job.status === 'en_route'
      ? { label: 'Ya llegué', status: 'on_site' }
      : job.status === 'on_site'
        ? { label: 'Subir foto de cierre y terminar', status: 'completed' }
        : null;

  return (
    <div className="stack active-job">
      <section className="live-hero">
        <p className="eyebrow">Trabajo activo</p>
        <h1>{STATUS_LABEL[job.status]}</h1>
        <p>{job.service_name} · {job.zone}</p>
        <div className="payout light">{mxn(job.plumber_payout_mxn)}</div>
      </section>
      {nextCta ? (
        <button className="btn block xl sticky-cta" disabled={busy} onClick={() => onStatus(nextCta.status)}>{nextCta.label}</button>
      ) : null}
      <div className="action-row">
        <a className="btn secondary" href={mapsUrl(job)} target="_blank" rel="noreferrer">Abrir en Google Maps</a>
        <button className="btn ghost" onClick={() => setChatOpen((value) => !value)}>Chat con cliente</button>
        {['on_site', 'awaiting_change_order'].includes(job.status) ? (
          <button className="btn ghost" onClick={() => setChangeOpen((value) => !value)}>Cotizar adicional</button>
        ) : null}
      </div>
      {job.status === 'on_site' ? (
        <label className="btn ghost block file-pick">
          {completion ? completion.name : 'Foto del trabajo terminado'}
          <input type="file" accept="image/*" capture="environment" onChange={(e) => setCompletion(e.target.files?.[0] || null)} />
        </label>
      ) : null}
      <section className="card stack">
        <strong>{job.address}</strong>
        <p className="muted">{job.address_refs}</p>
        <p>{job.problem_text}</p>
        <div className="photos">{(job.photos || []).map((photo) => <img key={photo.id} src={photo.url} alt="Foto del servicio" />)}</div>
      </section>
      {job.status === 'awaiting_change_order' ? <p className="muted">Esperando a que el cliente apruebe el adicional.</p> : null}

      {changeOpen && ['on_site', 'awaiting_change_order'].includes(job.status) ? (
        <section className="card stack">
          <h3>Cotizar adicional</h3>
          {changeItems.map((item, index) => (
            <div key={index} className="grid-2">
              <select
                value={item.service_id || ''}
                onChange={(e) => {
                  const service = services.find((s) => s.id === e.target.value);
                  const next = [...changeItems];
                  next[index] = service
                    ? { concept: service.name, amount_mxn: service.price_mxn, service_id: service.id }
                    : { concept: '', amount_mxn: '', service_id: '' };
                  setChangeItems(next);
                }}
              >
                <option value="">Concepto libre</option>
                {services.filter((s) => s.active).map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
              </select>
              <input placeholder="Concepto" value={item.concept} onChange={(e) => {
                const next = [...changeItems];
                next[index] = { ...item, concept: e.target.value };
                setChangeItems(next);
              }} />
              <input placeholder="Monto MXN" inputMode="numeric" value={item.amount_mxn} onChange={(e) => {
                const next = [...changeItems];
                next[index] = { ...item, amount_mxn: e.target.value };
                setChangeItems(next);
              }} />
            </div>
          ))}
          <button className="btn ghost" onClick={() => setChangeItems([...changeItems, { concept: '', amount_mxn: '' }])}>Agregar concepto</button>
          <label className="btn ghost block file-pick">Foto del adicional<input type="file" accept="image/*" onChange={(e) => setChangePhoto(e.target.files?.[0] || null)} /></label>
          <button className="btn secondary block" disabled={busy} onClick={onChangeOrder}>Enviar adicional al cliente</button>
        </section>
      ) : null}

      {chatOpen && job.chat_unlocked ? (
        <section className="card stack">
          <h3>Chat con cliente</h3>
          <div className="chat">
            {messages.map((message) => (
              <div key={message.id} className={`bubble ${message.sender_role === 'plumber' ? 'me' : message.sender_role === 'system' ? 'system' : ''}`}>{message.body}</div>
            ))}
          </div>
          <div className="row">
            <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Mensaje al cliente" />
            <button className="btn" disabled={busy} onClick={onSend}>Enviar</button>
          </div>
        </section>
      ) : null}

      {['completed', 'released'].includes(job.status) && !plumberReview ? (
        <section className="card stack">
          <h3>Califica al cliente</h3>
          <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentario opcional" />
          <button className="btn block" disabled={busy} onClick={onReview}>Enviar calificación</button>
        </section>
      ) : null}
    </div>
  );
}
