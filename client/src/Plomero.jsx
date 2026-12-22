import { useEffect, useState } from 'react';
import { api, mxn, STATUS_LABEL } from './api.js';
import MapView from './MapView.jsx';

export default function Plomero({ boot, plumberId, setPlumberId }) {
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
  const [profile, setProfile] = useState({ name: '', clabe: '', radius_km: 10, zone: '', bio: '' });

  const plumber = radar?.plumber || boot.plumbers.find((p) => p.id === plumberId);

  async function refresh() {
    const data = await api(`/api/plumber/radar?plumber_id=${plumberId}`);
    setRadar(data);
    setProfile({
      name: data.plumber.name || '',
      clabe: data.plumber.clabe || '',
      radius_km: data.plumber.radius_km || 10,
      zone: data.plumber.zone || '',
      bio: data.plumber.bio || '',
    });
    if (selected?.id) {
      const job = await api(`/api/jobs/${selected.id}?role=plumber`);
      setSelected(job);
      if (job.chat_unlocked) setMessages(await api(`/api/jobs/${job.id}/messages`));
    }
    if (tab === 'wallet') setWallet(await api(`/api/plumber/${plumberId}/wallet`));
  }

  useEffect(() => {
    setSelected(null);
    refresh().catch((err) => setError(err.message));
  }, [plumberId]);

  useEffect(() => {
    const timer = setInterval(() => refresh().catch(() => {}), 2500);
    return () => clearInterval(timer);
  }, [plumberId, selected?.id, tab]);

  useEffect(() => {
    if (tab === 'wallet') api(`/api/plumber/${plumberId}/wallet`).then(setWallet).catch((err) => setError(err.message));
  }, [tab, plumberId]);

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function openJob(id) {
    const job = await api(`/api/jobs/${id}?role=plumber`);
    setSelected(job);
    setTab('radar');
    if (job.chat_unlocked) setMessages(await api(`/api/jobs/${id}/messages`));
  }

  if (!plumber) return <main className="page"><p>Cargando perfil…</p></main>;

  return (
    <main className="page">
      <section className="card stack">
        <div className="spread">
          <div>
            <p className="eyebrow">App del plomero</p>
            <h1 className="display">En ruta</h1>
          </div>
          <select value={plumberId} onChange={(e) => setPlumberId(e.target.value)} aria-label="Elegir plomero de prueba">
            {boot.plumbers.map((item) => (
              <option key={item.id} value={item.id}>{item.name} · {item.zone}</option>
            ))}
          </select>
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
          <label>CLABE de 18 dígitos<input value={profile.clabe} onChange={(e) => setProfile({ ...profile, clabe: e.target.value })} inputMode="numeric" /></label>
          <label>Radio de servicio (km)<input type="number" value={profile.radius_km} onChange={(e) => setProfile({ ...profile, radius_km: e.target.value })} /></label>
          <label>Zona<input value={profile.zone} onChange={(e) => setProfile({ ...profile, zone: e.target.value })} /></label>
          <label>Presentación<textarea value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} /></label>
          <label className="btn ghost block file-pick">Subir foto de perfil<input type="file" accept="image/*" onChange={(e) => setProfile({ ...profile, photo: e.target.files?.[0] })} /></label>
          <label className="btn ghost block file-pick">Subir INE o identificación<input type="file" accept="image/*" onChange={(e) => setProfile({ ...profile, ine: e.target.files?.[0] })} /></label>
          {plumber.ine_url ? <img src={plumber.ine_url} alt="INE cargada" style={{ maxHeight: 140, borderRadius: 12 }} /> : null}
          <button className="btn block" disabled={busy} onClick={() => run(async () => {
            const form = new FormData();
            Object.entries(profile).forEach(([key, value]) => {
              if (value) form.append(key, value);
            });
            await api(`/api/plumber/${plumberId}`, { method: 'PATCH', body: form });
          })}>Guardar perfil</button>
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
