import { useEffect, useState } from 'react';
import { api, mxn, STATUS_LABEL } from './api.js';
import MapView from './MapView.jsx';
import { LoadingState, useToast } from './Toast.jsx';

export default function Plomero({ boot }) {
  const toast = useToast();
  const [session, setSession] = useState(null);
  const [mode, setMode] = useState('login');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [register, setRegister] = useState({
    name: '', phone: '', pin: '', clabe: '', zone: 'Zibatá', bio: '', ine: null, photo: null,
  });
  const [tab, setTab] = useState('radar');
  const [radar, setRadar] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [completion, setCompletion] = useState(null);
  const [changeItems, setChangeItems] = useState([{ concept: '', amount_mxn: '' }]);
  const [changePhoto, setChangePhoto] = useState(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [profile, setProfile] = useState({ name: '', phone: '', clabe: '', radius_km: 10, zone: '', bio: '', pin: '' });

  const plumberId = session?.plumber?.id;
  const plumber = radar?.plumber || session?.plumber;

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
    if (selected?.id) {
      const job = await api(`/api/jobs/${selected.id}?role=plumber`);
      setSelected(job);
      if (job.chat_unlocked) setMessages(await api(`/api/jobs/${job.id}/messages?role=plumber`));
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
    const job = await api(`/api/jobs/${id}?role=plumber`);
    setSelected(job);
    setTab('radar');
    if (job.chat_unlocked) setMessages(await api(`/api/jobs/${id}/messages?role=plumber`));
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
      toast.success('Listo, ya estás en ruta.');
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
      <main className="page">
        <section className="login-card card stack">
          <p className="eyebrow">App del plomero</p>
          <h1 className="display">{mode === 'login' ? 'Entra con tu PIN' : 'Regístrate en 1 minuto'}</h1>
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
              <button className="btn block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
              <button type="button" className="btn ghost block" onClick={() => { setMode('register'); setError(''); }}>Quiero registrarme</button>
            </form>
          ) : (
            <form className="stack" onSubmit={submitRegister}>
              <p className="muted">Nombre, teléfono, PIN, CLABE e INE. El operador te verifica después.</p>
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
              {error ? <p className="error">{error}</p> : null}
              <button className="btn block" disabled={busy}>{busy ? 'Enviando…' : 'Crear mi perfil'}</button>
              <button type="button" className="btn ghost block" onClick={() => { setMode('login'); setError(''); }}>Ya tengo PIN</button>
            </form>
          )}
        </section>
      </main>
    );
  }

  if (!plumber) return <main className="page"><LoadingState label="Cargando perfil…" /></main>;

  return (
    <main className="page">
      <section className="card stack">
        <div className="spread">
          <div>
            <p className="eyebrow">App del plomero</p>
            <h1 className="display">En ruta</h1>
          </div>
          <button className="btn ghost" onClick={logout}>Salir</button>
        </div>
        <div className="plumber-card">
          <img src={plumber.photo_url} alt={plumber.name} />
          <div>
            <strong>{plumber.name}</strong>
            <div className="small muted">{plumber.zone} · {plumber.rating_avg?.toFixed?.(1) || plumber.rating_avg} ★ · prioridad {Math.round(plumber.priority_score)}</div>
            <span className={`badge ${plumber.verification === 'verified' ? 'ok' : 'warn'}`}>
              {plumber.verification === 'verified' ? 'Verificado' : plumber.verification === 'pending' ? 'Pendiente de verificación' : 'Suspendido'}
            </span>
          </div>
        </div>
        <div className="toggle">
          <div>
            <strong>{plumber.online ? 'En línea' : 'Fuera de línea'}</strong>
            <div className="small">Los servicios pagados solo llegan si estás en línea.</div>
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
        <button className={tab === 'radar' ? 'active' : ''} onClick={() => setTab('radar')}>Radar</button>
        <button className={tab === 'wallet' ? 'active' : ''} onClick={() => setTab('wallet')}>Billetera</button>
        <button className={tab === 'perfil' ? 'active' : ''} onClick={() => setTab('perfil')}>Perfil</button>
      </div>
      {busy ? <LoadingState label="Actualizando…" /> : null}
      {error ? <p className="error">{error}</p> : null}

      {plumber.verification !== 'verified' && (
        <section className="card">
          <h2>Tu perfil está en revisión</h2>
          <p>El operador del piloto va a revisar tu INE y tu CLABE. Cuando te verifiquen podrás ponerte en línea y aceptar servicios.</p>
        </section>
      )}

      {tab === 'radar' && !selected && (
        <>
          <MapView
            height={320}
            center={[plumber.lat, plumber.lng]}
            marker={[plumber.lat, plumber.lng]}
            radiusKm={plumber.radius_km}
            markers={(radar?.open_jobs || []).map((job) => ({
              id: job.id,
              lat: job.lat,
              lng: job.lng,
              onClick: () => openJob(job.id),
            }))}
          />
          <section className="card stack" style={{ marginTop: 12 }}>
            <h2>Servicios cerca de ti</h2>
            {(radar?.open_jobs || []).length === 0 ? <p className="muted">No hay servicios abiertos en tu radio ahora.</p> : null}
            {(radar?.open_jobs || []).map((job) => (
              <button key={job.id} className="choice" onClick={() => openJob(job.id)}>
                <div className="spread">
                  <strong>{job.service_name}</strong>
                  <span className="badge">{mxn(job.plumber_payout_mxn)}</span>
                </div>
                <div className="small muted">{job.zone} · {job.schedule_window} · pago neto para ti</div>
              </button>
            ))}
          </section>
          <section className="card stack">
            <h2>Mis trabajos</h2>
            {(radar?.active_jobs || []).map((job) => (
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

      {tab === 'radar' && selected && (
        <JobOffer
          job={selected}
          plumber={plumber}
          messages={messages}
          chatText={chatText}
          setChatText={setChatText}
          completion={completion}
          setCompletion={setCompletion}
          changeItems={changeItems}
          setChangeItems={setChangeItems}
          changePhoto={changePhoto}
          setChangePhoto={setChangePhoto}
          stars={stars}
          setStars={setStars}
          comment={comment}
          setComment={setComment}
          busy={busy}
          onBack={() => setSelected(null)}
          onAccept={() => run(async () => {
            const job = await api(`/api/jobs/${selected.id}/accept`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ plumber_id: plumberId }),
            });
            setSelected(job);
          })}
          onStatus={(status) => run(async () => {
            const form = new FormData();
            form.append('status', status);
            if (status === 'completed') {
              if (!completion) throw new Error('Sube la foto del trabajo terminado.');
              form.append('photo', completion);
            }
            const job = await api(`/api/jobs/${selected.id}/status`, { method: 'POST', body: form });
            setSelected(job);
          })}
          onSend={() => run(async () => {
            await api(`/api/jobs/${selected.id}/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'plumber', body: chatText }),
            });
            setChatText('');
            setMessages(await api(`/api/jobs/${selected.id}/messages`));
          })}
          onChangeOrder={() => run(async () => {
            const form = new FormData();
            form.append('items', JSON.stringify(changeItems.map((item) => ({
              concept: item.concept,
              amount_mxn: Number(item.amount_mxn),
              service_id: item.service_id || null,
            }))));
            if (changePhoto) form.append('photo', changePhoto);
            const job = await api(`/api/jobs/${selected.id}/change-orders`, { method: 'POST', body: form });
            setSelected(job);
          })}
          onReview={() => run(async () => {
            const job = await api(`/api/jobs/${selected.id}/reviews`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: 'plumber', stars, comment }),
            });
            setSelected(job);
          })}
          services={boot.services}
        />
      )}

      {tab === 'wallet' && wallet && (
        <section className="stack">
          <div className="grid-2">
            <article className="card"><p className="eyebrow">Saldo retenido</p><div className="price">{mxn(wallet.held_mxn)}</div><p className="small muted">En curso, hasta que el cliente confirme.</p></article>
            <article className="card"><p className="eyebrow">Listo para SPEI</p><div className="price">{mxn(wallet.ready_mxn)}</div><p className="small muted">Saldo liberado. El operador lo deposita a tu CLABE.</p></article>
          </div>
          <section className="card">
            <h2>Historial</h2>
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

function JobOffer({
  job, plumber, messages, chatText, setChatText, completion, setCompletion,
  changeItems, setChangeItems, changePhoto, setChangePhoto, stars, setStars, comment, setComment,
  busy, onBack, onAccept, onStatus, onSend, onChangeOrder, onReview, services,
}) {
  const mine = job.plumber?.id === plumber.id;
  const plumberReview = job.reviews?.find((r) => r.from_role === 'plumber');

  return (
    <div className="stack">
      <button className="btn ghost" onClick={onBack}>Volver al radar</button>
      <section className="card stack">
        <div className="spread">
          <h2>{job.service_name || 'Servicio'}</h2>
          <span className="badge">{STATUS_LABEL[job.status]}</span>
        </div>
        <p className="eyebrow">Zona aproximada</p>
        <strong>{job.zone}</strong>
        {job.address ? <p>{job.address}<br /><span className="muted">{job.address_refs}</span></p> : <p className="muted">La dirección exacta se abre cuando aceptas.</p>}
        <MapView height={200} center={[job.lat, job.lng]} marker={[job.lat, job.lng]} />
        <p>{job.problem_text}</p>
        <p className="muted">{job.diagnostic?.summary}</p>
        <div className="stack">
          {(job.diagnostic?.answers || []).map((item) => (
            <div key={item.question} className="small"><strong>{item.question}</strong><div>{item.answer}</div></div>
          ))}
        </div>
        <div className="photos">{(job.photos || []).map((photo) => <img key={photo.id} src={photo.url} alt="Foto del problema" />)}</div>
        <p>{job.schedule_date} · {job.schedule_window}</p>
        <div className="price">{mxn(job.plumber_payout_mxn)}</div>
        <p className="small muted">Pago neto para ti, ya descontada la comisión de la plataforma. El cliente pagó {mxn(job.total_mxn)}.</p>
        {job.status === 'paid_searching' && (
          <button className="btn block" disabled={busy || !plumber.online} onClick={onAccept}>Aceptar servicio</button>
        )}
      </section>

      {mine && job.status === 'accepted' && <button className="btn block" disabled={busy} onClick={() => onStatus('en_route')}>Voy en camino</button>}
      {mine && job.status === 'en_route' && <button className="btn block" disabled={busy} onClick={() => onStatus('on_site')}>Ya llegué</button>}

      {mine && ['on_site', 'awaiting_change_order'].includes(job.status) && (
        <section className="card stack">
          <h3>Orden de adicional</h3>
          <p className="small muted">Si hace falta pieza o trabajo extra, mándalo antes de hacerlo. El cliente lo aprueba y paga en la app.</p>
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
      )}

      {mine && job.status === 'on_site' && (
        <section className="card stack">
          <h3>Cerrar trabajo</h3>
          <label className="btn ghost block file-pick">Foto del trabajo terminado<input type="file" accept="image/*" capture="environment" onChange={(e) => setCompletion(e.target.files?.[0] || null)} /></label>
          <button className="btn block" disabled={busy} onClick={() => onStatus('completed')}>Marcar terminado</button>
        </section>
      )}

      {mine && job.chat_unlocked && (
        <section className="card stack">
          <h3>Chat protegido</h3>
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
      )}

      {mine && ['completed', 'released'].includes(job.status) && !plumberReview && (
        <section className="card stack">
          <h3>Califica al cliente</h3>
          <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentario opcional" />
          <button className="btn block" disabled={busy} onClick={onReview}>Enviar calificación</button>
        </section>
      )}
    </div>
  );
}
