// Entrar (docs/cuentas.md): la hoja para entrar, con sus pasos (métodos, email y código), y la pantalla "Elegí tu nombre"
// de la primera vez. Entrar y crear una cuenta son el mismo camino. La lógica de la sesión está en useSession.js.
import { useEffect, useRef, useState } from 'react';
import { SAMPLE } from '@soulnet/model/presets';
import { api } from './api.js';
import { useApp } from './ctx.js';
import { loadMethods, reasonOf } from './enter.js';
import { I, Loading, ErrorNote } from './ui.jsx';

const DEV = import.meta.env.DEV;
// los usuarios de ejemplo que crea npm run db:seed (mismo nombre de usuario que arma el seed)
const SEEDED = DEV ? SAMPLE.filter(Boolean).map((p) => p.handle.replace(/^@/, '').replace(/[^a-z0-9_]/gi, '_').toLowerCase()) : [];

const RESEND_S = 60;
const WAIT = 'Esperá un momento antes de pedir otro código.';
const TOO_MANY = 'Demasiados intentos. Pedí un código nuevo.';

const ICON = {
  google: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285f4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2.1-2 3.3-4.8 3.3-8.2z" />
      <path fill="#34a853" d="M12 23c3 0 5.5-1 7.3-2.6l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23z" />
      <path fill="#fbbc05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7H2.2a11 11 0 0 0 0 9.9z" />
      <path fill="#ea4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.2 7l3.6 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  ),
  apple: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 12.7c0-2.5 2-3.7 2.1-3.8a4.6 4.6 0 0 0-3.6-1.9c-1.5-.2-3 .9-3.7.9-.8 0-2-.9-3.2-.9a4.8 4.8 0 0 0-4 2.5c-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3.1 2.4 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8 2.2-1.2 3-2.4c.9-1.3 1.3-2.6 1.3-2.7a4.2 4.2 0 0 1-2.6-3.9zM14.6 5.4c.7-.8 1.1-1.9 1-3a4.4 4.4 0 0 0-2.9 1.5c-.6.7-1.2 1.8-1 2.9 1.1.1 2.2-.6 2.9-1.4z" /></svg>,
  email: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7.5 8 6 8-6" /></svg>,
};
const METHOD = { google: 'Continuar con Google', apple: 'Continuar con Apple', email: 'Continuar con email' };

// ---------- piezas ----------

// Cuánto tapa el teclado del celular, que no achica lo que está fijo en la pantalla (iOS).
function useKeyboard() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const fit = () => setH(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    fit();
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);
  return h;
}

// Arrastrar la hoja hacia abajo la cierra (menos desde un campo de texto, para poder elegir lo escrito).
function useDragDown(ref, onClose) {
  const drag = useRef(null);
  const stop = useRef(false); // lo que sigue a un arrastre no es un toque
  const set = (y, anim) => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = anim ? 'transform .25s cubic-bezier(.22,.9,.24,1)' : 'none';
    el.style.transform = y ? `translateY(${y}px)` : '';
  };
  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.on) return;
    const y = e.clientY - d.y;
    const fast = y / Math.max(1, e.timeStamp - d.t) > 0.5;
    if (e.type === 'pointerup' && (y > ref.current.offsetHeight * 0.3 || (fast && y > 40))) onClose(); else set(0, true);
  };
  return {
    onPointerDown: (e) => {
      stop.current = false;
      if (!e.isPrimary || e.button || e.target.closest('input, .grow-x') || ref.current.scrollTop > 0) return;
      drag.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId, on: false };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const y = e.clientY - d.y;
      if (!d.on) {
        if (y < 8) return;
        d.on = true;
        stop.current = true;
        // la animación de entrada terminada sigue mandando sobre `transform`
        ref.current.style.animation = 'none';
        ref.current.setPointerCapture(d.id);
      }
      set(Math.max(0, y), false);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (e) => { if (stop.current) { stop.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
}

// El foco queda adentro mientras está abierta, y al cerrarse vuelve a donde estaba. Escape la cierra.
function useDialog(ref, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus();
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key !== 'Tab' || !ref.current) return;
      const els = [...ref.current.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled)')].filter((x) => x.tabIndex >= 0);
      if (!els.length) return;
      const i = els.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i < 0 || i === els.length - 1) { e.preventDefault(); els[e.shiftKey ? els.length - 1 : 0].focus(); }
    };
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); if (prev && prev.focus && prev.isConnected) prev.focus({ preventScroll: true }); };
  }, [ref]);
}

const Spin = () => <span className="gspin" aria-hidden="true" />;

// Los Términos y la Política de privacidad.
// TODO(producto): sus textos están pendientes en docs/cuentas.md; cuando estén, los enlaces llevan a ellos.
function Terms() {
  const { toast } = useApp();
  const soon = () => toast('Este texto todavía no está escrito.');
  return (
    <p className="gsmall gterms">
      Si no tenés cuenta, se crea al continuar. Al continuar aceptás los <button type="button" onClick={soon}>Términos</button> y la <button type="button" onClick={soon}>Política de privacidad</button>.
    </p>
  );
}

// ---------- la hoja para entrar ----------

// ui: { action, step, error }. Los pasos van con el historial (useSession.js).
export function LoginSheet({ enter }) {
  const { ui } = enter;
  const ref = useRef(null);
  const kb = useKeyboard();
  const [busy, setBusy] = useState(null); // el botón que está esperando al servidor
  const [err, setErr] = useState(null);
  const [methods, setMethods] = useState(null);
  const [mErr, setMErr] = useState(null);
  const [email, setEmail] = useState('');
  // el último código enviado: { email, until (cuándo se puede pedir otro) }
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [, tick] = useState(0);
  const codeRef = useRef(null);
  const step = ui.step === 3 && !sent ? 2 : ui.step;
  const error = err || ui.error;

  const close = () => enter.close();
  useDialog(ref, close);
  const drag = useDragDown(ref, close);

  const getMethods = () => { setMErr(null); loadMethods().then(setMethods, setMErr); };
  useEffect(getMethods, []);
  // cada paso arranca sin el error del anterior
  useEffect(() => { setErr(null); setCode(''); }, [step]);
  // la cuenta regresiva para reenviar
  const left = sent ? Math.max(0, Math.ceil((sent.until - Date.now()) / 1000)) : 0;
  useEffect(() => {
    if (step !== 3 || !left) return undefined;
    const t = setTimeout(() => tick((x) => x + 1), 500);
    return () => clearTimeout(t);
  });

  // espera una respuesta del servidor: mientras tanto, los demás botones no responden
  const wait = async (who, f) => {
    if (busy) return;
    setBusy(who);
    setErr(null);
    let stay = false;
    try { stay = await f(); } catch (e) { setErr(e.message); }
    if (!stay) setBusy(null);
  };

  const pick = (m) => {
    if (m === 'email') { enter.next(2); return; }
    wait(m, async () => {
      try {
        await enter.goProvider(m);
        return true; // ya se está yendo a la página del proveedor
      } catch (e) {
        throw e.status === 0 ? e : new Error(`No se pudo entrar con ${m === 'google' ? 'Google' : 'Apple'}. Probá de nuevo.`);
      }
    });
  };

  const send = async (to) => {
    try {
      await api.sendCode(to);
      setSent({ email: to, until: Date.now() + RESEND_S * 1000 });
    } catch (e) {
      if (e.status === 429) {
        const s = e.body && e.body.retryAfter;
        // ya se le mandó uno hace menos de un minuto
        if (s) setSent((x) => (x && x.email === to ? { ...x, until: Date.now() + s * 1000 } : x));
        throw new Error(WAIT);
      }
      if (e.status === 400) throw new Error('Revisá el email: no parece estar bien escrito.');
      throw e;
    }
  };
  const submitEmail = (e) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!to) return;
    // se volvió para atrás y el código que ya se mandó a ese email sigue sirviendo
    if (sent && sent.email === to && sent.until > Date.now()) { enter.next(3); return; }
    wait('send', async () => { await send(to); enter.next(3); });
  };
  const resend = () => wait('resend', async () => {
    setCode('');
    await send(sent.email);
    if (codeRef.current) codeRef.current.focus();
  });
  const submitCode = (c) => wait('code', async () => {
    try {
      await api.enterCode(sent.email, c);
    } catch (e) {
      setCode('');
      if (codeRef.current) codeRef.current.focus();
      const b = e.body || {};
      if (b.code === 'INVALID_OTP') {
        if (b.attemptsLeft === 0) throw new Error(TOO_MANY);
        throw new Error('El código no es correcto.' + (b.attemptsLeft ? (b.attemptsLeft === 1 ? ' Te queda 1 intento.' : ` Te quedan ${b.attemptsLeft} intentos.`) : ''));
      }
      if (b.code === 'OTP_EXPIRED') throw new Error('El código venció. Pedí uno nuevo.');
      if (b.code === 'TOO_MANY_ATTEMPTS') throw new Error(TOO_MANY);
      if (e.status === 429) throw new Error('Esperá un momento antes de volver a probar.');
      throw e;
    }
    await enter.entered();
    return true;
  });
  const onCode = (e) => {
    const c = e.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(c);
    if (c.length === 6 && !busy) submitCode(c);
  };
  const devLogin = (username) => wait('dev:' + username, async () => {
    try { await api.devLogin(username); } catch (e) { throw e.status === 404 ? new Error('No existe ese usuario. ¿Corriste npm run db:seed?') : e; }
    await enter.entered();
    return true;
  });

  const errNote = error && <p className="gfail" role="alert" id="enter-err">{error}</p>;
  const inputErr = error ? { 'aria-invalid': true, 'aria-describedby': 'enter-err' } : {};

  return (
    <div className="gsheet genter" style={{ paddingBottom: kb }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section className="gsheet-in" role="dialog" aria-modal="true" aria-label="Entrá a Soulnet" aria-busy={busy ? true : undefined} tabIndex={-1} ref={ref} {...drag}>
        <span className="ghandle" aria-hidden="true"><i /></span>
        {step > 1 && <button type="button" className="gib genter-back" aria-label="Volver" onClick={enter.back}>{I.back}</button>}
        <button type="button" className="gib genter-x" aria-label="Cerrar" onClick={close}>{I.close}</button>

        {step === 1 && (
          <>
            <div className="genter-h">
              <h2>Entrá a Soulnet</h2>
              <p className="gp">{reasonOf(ui.action)}</p>
            </div>
            {mErr && <ErrorNote error={mErr} onRetry={getMethods} />}
            {!methods && !mErr && <Loading />}
            {methods && methods.map((m) => (
              <button key={m} type="button" className={'gbtn lg gmethod' + (m === methods[0] ? ' light' : '')} disabled={!!busy && busy !== m} aria-busy={busy === m ? true : undefined} onClick={() => pick(m)}>
                {busy === m ? <Spin /> : ICON[m]}{METHOD[m]}
              </button>
            ))}
            {errNote}
            {methods && <Terms />}
            {DEV && methods && (
              <div className="gdev">
                <span className="gsmall">Entrar como… (desarrollo)</span>
                <div className="grow-x">
                  {SEEDED.map((u) => <button key={u} type="button" className="gbtn sm" disabled={!!busy} onClick={() => devLogin(u)}>@{u}</button>)}
                </div>
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <form onSubmit={submitEmail} noValidate>
            <div className="genter-h in"><h2>Continuar con email</h2></div>
            <label className="gfield"><span>Tu email</span>
              <input
                type="email" name="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" autoFocus
                placeholder="ana@ejemplo.com" value={email} onChange={(e) => { setEmail(e.target.value); setErr(null); }} {...inputErr}
              />
            </label>
            {errNote}
            <button type="submit" className="gbtn light lg" disabled={!email.trim() && !busy} aria-busy={busy ? true : undefined}>{busy ? <Spin /> : null}Enviar código</button>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) submitCode(code); }} noValidate>
            <div className="genter-h in">
              <h2>Escribí el código</h2>
              <p className="gp">Te mandamos un código a <b>{sent.email}</b>. Vence en 10 minutos.</p>
            </div>
            <label className="gfield gcode"><span>Código de 6 dígitos</span>
              <input
                ref={codeRef} type="text" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                value={code} readOnly={busy === 'code'} onChange={onCode} {...inputErr}
              />
            </label>
            {errNote}
            {busy === 'code' && <p className="gp gwait" role="status"><Spin />Entrando…</p>}
            <div className="gcode-acts">
              <button type="button" className="gbtn" disabled={left > 0 || (!!busy && busy !== 'resend')} aria-busy={busy === 'resend' ? true : undefined} onClick={resend}>
                {busy === 'resend' && <Spin />}Reenviar código{left > 0 ? ` (${left} s)` : ''}
              </button>
              <button type="button" className="gbtn ghost" disabled={!!busy} onClick={enter.back}>Usar otro email</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

// ---------- "Elegí tu nombre" ----------

const REASON = {
  taken: 'Ya está en uso',
  reserved: 'Ya está en uso', // un nombre reservado no se puede usar: para quien elige es lo mismo
  format: 'Solo letras sin acentos, números y _',
  length: 'Entre 3 y 30 caracteres',
};

export function NameScreen({ enter }) {
  const { fail } = useApp();
  const ref = useRef(null);
  const kb = useKeyboard();
  const [username, setUsername] = useState((enter.suggested && enter.suggested.username) || '');
  const [displayName, setDisplayName] = useState((enter.suggested && enter.suggested.displayName) || '');
  // { name, ok, text }: lo último que se supo de un @usuario
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [again, setAgain] = useState(0);
  const close = () => enter.close();
  useDialog(ref, close);

  // se vuelve a entrar si la sesión se cerró mientras tanto
  const lost = (e) => {
    if (e.status !== 401) return false;
    const { action } = enter.ui;
    enter.close(() => fail(e, action));
    return true;
  };

  useEffect(() => {
    let off = false;
    const t = setTimeout(() => {
      api.usernameAvailable(username).then((r) => {
        if (!off) setCheck({ name: username, ok: r.available, text: r.available ? 'Disponible' : REASON[r.reason] || 'No se puede usar' });
      }, (e) => { if (!off && !lost(e)) setCheck({ name: username, ok: false, text: e.message, retry: true }); });
    }, 300);
    return () => { off = true; clearTimeout(t); };
  }, [username, again]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = check && check.name === username ? check : null;
  const done = async (e) => {
    e.preventDefault();
    if (busy || !cur || !cur.ok) return;
    setBusy(true);
    setErr(null);
    try {
      try {
        await api.createProfile({ username, displayName: displayName.trim() });
      } catch (x) {
        // el perfil ya se creó (por ejemplo, en otra pestaña): se entra con ese
        if (!(x.body && x.body.code === 'has_profile')) throw x;
      }
      await enter.entered();
    } catch (x) {
      setBusy(false);
      if (lost(x)) return;
      const r = x.body && REASON[x.body.code];
      if (r) setCheck({ name: username, ok: false, text: r }); else setErr(x.message);
    }
  };

  return (
    <div className="gname" style={{ bottom: kb }} role="dialog" aria-modal="true" aria-label="Elegí tu nombre" tabIndex={-1} ref={ref}>
      <button type="button" className="gib genter-x" aria-label="Cerrar" onClick={close}>{I.close}</button>
      <form onSubmit={done} noValidate>
        <div className="gname-in">
          <h1>Elegí tu nombre</h1>
          <p className="gp">Así te van a ver los demás.</p>
          <label className="gfield"><span>@usuario</span>
            <input
              name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40} enterKeyHint="next"
              value={username} aria-describedby="name-st" aria-invalid={cur && !cur.ok ? true : undefined}
              onChange={(e) => setUsername(e.target.value.trim().replace(/^@/, '').toLowerCase())}
            />
            <small id="name-st" role="status" className={cur ? (cur.ok ? 'ok' : 'no') : ''}>
              {cur ? <>{cur.ok && I.check}{cur.text}</> : 'Fijándonos si está disponible…'}
            </small>
          </label>
          {cur && cur.retry && <button type="button" className="gbtn sm" onClick={() => { setCheck(null); setAgain((x) => x + 1); }}>Reintentar</button>}
          <label className="gfield"><span>Nombre visible</span>
            <input name="name" autoComplete="name" maxLength={50} enterKeyHint="done" placeholder={username} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            <small>Si lo dejás vacío, se usa tu @usuario.</small>
          </label>
          {err && <p className="gfail" role="alert">{err}</p>}
        </div>
        <div className="gname-b">
          <button type="submit" className="gbtn light lg" disabled={!busy && !(cur && cur.ok)} aria-busy={busy ? true : undefined}>{busy ? <Spin /> : null}Listo</button>
        </div>
      </form>
    </div>
  );
}
