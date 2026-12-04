// La sesión en la aplicación (docs/cuentas.md): quién soy, y la hoja para entrar y "Elegí tu nombre" (Enter.jsx).
// - `me`: undefined mientras no se sabe (la aplicación no espera), null sin cuenta o con una cuenta sin @usuario.
// - `gate(acción)`: lo que pide cuenta pregunta primero acá. Si no hay, abre la hoja (o "Elegí tu nombre", si lo que
//   falta es el perfil) con esa acción pendiente y devuelve false. Al entrar, la acción se hace sola.
// - `fail(error, acción)`: si un pedido falló porque la sesión venció, lo mismo; si no, muestra el aviso de error.
// - `epoch`: sube cada vez que se entra. Las pantallas vuelven a pedir lo suyo, ahora como ese usuario.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, authCode, onAuthLost } from './api.js';
import { backUrl, keepReturn, loadMethods, PROVIDER, returned, takeReturn } from './enter.js';

// Mientras está abierta, la hoja tiene su propia entrada en el historial por cada paso (con la misma dirección): Atrás,
// el de la aplicación o el del sistema, vuelve al paso anterior o la cierra. Al entrar, esas entradas se sacan. Guardan
// también lo que tuviera la entrada de abajo (los pasos de Nuevo post, el editor), que así no se entera.
const ENT = 'soulnetEnter';
const level = () => (history.state && history.state[ENT]) || 0;
const push = (n) => history.pushState({ ...history.state, [ENT]: n }, '', location.href);

const failedWith = (provider) => `No se pudo entrar${provider ? ` con ${PROVIDER[provider]}` : ''}. Probá de nuevo.`;

let booted = false;

// onEnter(acción, usuario): hace la acción pendiente. Devuelve una promesa.
export default function useSession({ toast, onEnter }) {
  const [me, setMeState] = useState(undefined);
  const meRef = useRef(undefined);
  const setMe = useCallback((u) => { meRef.current = u; setMeState(u); }, []);
  // el último usuario que hubo: si la sesión vence, lo que se estaba viendo sigue en su lugar
  const last = useRef(null);
  if (me) last.current = me;
  const suggested = useRef(null); // { username, displayName } si la cuenta todavía no eligió su @usuario
  const [bootError, setBootError] = useState(null);
  const [epoch, setEpoch] = useState(0);
  // { kind: 'sheet' | 'name', action, step (1: métodos, 2: email, 3: código), error, n } o null
  const [ui, setUiState] = useState(null);
  const uiRef = useRef(null);
  const setUi = useCallback((u) => { uiRef.current = u; setUiState(u); }, []);
  const after = useRef(null);
  const enterRef = useRef(onEnter);
  enterRef.current = onEnter;

  const inflight = useRef(null);
  // `fresh`: si ya había un pedido en camino (de antes de entrar), se hace otro
  const loadMe = useCallback(async (fresh = false) => {
    if (fresh && inflight.current) await inflight.current.catch(() => {});
    if (!inflight.current) {
      inflight.current = api.me().then((r) => {
        suggested.current = r.needsProfile ? r.suggested : null;
        setBootError(null);
        setMe(r.user);
        return r;
      }, (e) => { setBootError(e); throw e; }).finally(() => { inflight.current = null; });
    }
    return inflight.current;
  }, [setMe]);

  // ---------- abrir y cerrar ----------
  const open = useCallback((action, error = null) => {
    if (uiRef.current) return;
    if (level()) history.replaceState({ ...history.state, [ENT]: 1 }, ''); else push(1);
    setUi({ kind: suggested.current ? 'name' : 'sheet', action, step: 1, error, n: Date.now() });
  }, [setUi]);
  // saca del historial lo de la hoja y después sigue
  const close = useCallback((then) => {
    const n = level();
    if (n) { after.current = then || null; history.go(-n); return; }
    setUi(null);
    if (then) then();
  }, [setUi]);
  useEffect(() => {
    const on = () => {
      const n = level();
      const u = uiRef.current;
      if (!n) {
        if (u) setUi(null);
        const f = after.current;
        after.current = null;
        if (f) f(); else if (u && u.action && u.action.onCancel) u.action.onCancel();
      } else if (!u) {
        history.go(-n); // Adelante, hacia una hoja que ya se cerró
      } else setUi({ ...u, step: n, error: null });
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, [setUi]);

  const finish = useCallback(async (action, user) => {
    toast(`Entraste como @${user.username}.`);
    try { await enterRef.current(action || { do: 'enter' }, user); } catch (e) { toast(e.message || 'No se pudo hacer.'); }
    setEpoch((x) => x + 1);
  }, [toast]);

  // hay una sesión nueva (o un perfil nuevo): se cierra la hoja y se retoma lo que se quería hacer
  const entered = useCallback(async () => {
    const r = await loadMe(true);
    const { action } = uiRef.current || {};
    if (r.user) close(() => finish(action, r.user));
    else if (r.needsProfile) close(() => open(action));
    else throw new Error(failedWith(null)); // el navegador no guardó la cookie
  }, [loadMe, close, open, finish]);

  // ---------- pedir cuenta ----------
  const gate = useCallback((action) => {
    if (meRef.current) return true;
    if (meRef.current === undefined) {
      // todavía no se sabe si hay sesión
      loadMe().then(async (r) => {
        if (!r.user) { open(action); return; }
        await enterRef.current(action, r.user);
        setEpoch((x) => x + 1);
      }).catch((e) => toast(e.message));
    } else open(action);
    return false;
  }, [loadMe, open, toast]);
  const fail = useCallback((e, action) => {
    const code = authCode(e);
    if (!code) { toast((e && e.message) || 'Algo salió mal. Probá de nuevo.'); return false; }
    if (code === 'no_profile' && !suggested.current) loadMe().then(() => open(action), () => toast(e.message));
    else open(action);
    return true;
  }, [loadMe, open, toast]);
  // la sesión venció o se cerró en otro dispositivo: se sigue sin cuenta, sin tocar lo que se ve
  useEffect(() => {
    onAuthLost((code) => {
      if (code === 'no_session') suggested.current = null;
      setMe(null);
    });
    return () => onAuthLost(() => {});
  }, [setMe]);

  // ---------- Google y Apple ----------
  const goProvider = useCallback(async (provider) => {
    const { url } = await api.social(provider, backUrl());
    const { action } = uiRef.current || {};
    if (action && action.keep) await action.keep();
    keepReturn(provider, action);
    location.href = url;
  }, []);
  // se volvió con Atrás desde la página del proveedor, y el navegador muestra la aplicación tal como había quedado
  useEffect(() => {
    const on = (ev) => {
      if (!ev.persisted) return;
      const r = takeReturn();
      if (!r || !uiRef.current) return;
      const no = () => { if (uiRef.current) setUi({ ...uiRef.current, step: 1, error: failedWith(r.provider), n: Date.now() }); };
      entered().catch(no);
    };
    window.addEventListener('pageshow', on);
    return () => window.removeEventListener('pageshow', on);
  }, [entered, setUi]);

  // ---------- al abrir la aplicación ----------
  // Si se vuelve sin haber entrado y se estaba escribiendo un post, la hoja espera a que lo escrito esté en su lugar (con
  // sus pasos en el historial): avisa esa pantalla, que además da la acción pendiente entera.
  const late = useRef(null);
  const onTop = useRef(returned && returned.action.do === 'publish' ? null : { action: null });
  const resumed = useCallback((action = null) => {
    if (onTop.current) return;
    onTop.current = { action };
    if (late.current) late.current();
  }, []);
  useEffect(() => {
    if (booted) return;
    booted = true;
    // al recargar con la hoja abierta, queda la pantalla de abajo
    if (!returned && level()) close();
    loadMe().then((r) => {
      if (!r.user && !r.needsProfile) loadMethods().catch(() => {});
      if (!returned) return;
      if (r.user) close(() => finish(returned.action, r.user));
      else {
        late.current = () => open(onTop.current.action || returned.action, r.needsProfile ? null : failedWith(returned.provider));
        if (onTop.current) late.current();
      }
    }).catch(() => {});
  }, [loadMe, close, open, finish]);

  // ---------- cerrar sesión ----------
  const signOut = useCallback(async (all) => {
    try {
      if (all) await api.signOutAll();
    } catch (e) { if (e.status !== 401) throw e; } // ya estaba cerrada
    await api.signOut();
    suggested.current = null;
    last.current = null;
    setMe(null);
  }, [setMe]);

  return useMemo(() => ({
    me, last, epoch, bootError, loadMe, gate, fail, signOut, resumed,
    enter: {
      ui, suggested: suggested.current, entered, goProvider, close,
      // avanzar un paso de la hoja
      next: (step) => { push(step); setUi({ ...uiRef.current, step, error: null }); },
      back: () => history.back(),
    },
  }), [me, epoch, bootError, ui, loadMe, gate, fail, signOut, resumed, entered, goProvider, close, setUi]);
}
