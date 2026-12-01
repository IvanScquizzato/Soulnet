// Entrar (provisorio). TODO(producto): CLAUDE.md todavía no define el registro ni el inicio de sesión. Mientras tanto,
// solo para desarrollo, se entra con un nombre de usuario existente (sin contraseña) o se crea uno.
import { useState } from 'react';
import { SAMPLE } from '@soulnet/model/presets';
import { api } from '../api.js';

// los usuarios de ejemplo que crea npm run db:seed (mismo nombre de usuario que arma el seed)
const SEEDED = SAMPLE.filter(Boolean).map((p) => ({ name: p.name, username: p.handle.replace(/^@/, '').replace(/[^a-z0-9_]/gi, '_').toLowerCase() }));

export default function Login({ onIn }) {
  const [username, setUsername] = useState('');
  const [nu, setNu] = useState({ username: '', displayName: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const enter = async (name) => {
    setBusy(true);
    setErr(null);
    try { onIn(await api.user(name.replace(/^@/, '').trim())); } catch (e) {
      setErr(e.status === 404 ? 'No existe ese usuario.' : e.status === 0 ? 'No se pudo conectar con el servidor. ¿Está corriendo la API (npm run dev:api)?' : e.message);
    } finally { setBusy(false); }
  };
  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try { onIn(await api.createUser({ username: nu.username.replace(/^@/, '').trim(), displayName: nu.displayName.trim() })); } catch (e2) {
      const issues = e2.body && e2.body.issues;
      setErr(issues ? issues.map((i) => i.message).join(' ') : e2.message);
    } finally { setBusy(false); }
  };

  return (
    <div className="scr gpage glogin">
      <div className="gpage-in">
        <h1 className="logo xl">soulnet</h1>
        <p className="gp">Cada post cuenta algo de quien lo publicó.</p>
        <div className="gcard">
          <form onSubmit={(e) => { e.preventDefault(); enter(username); }}>
            <label className="gfield"><span>Entrar con tu nombre de usuario</span>
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@usuario" autoCapitalize="none" autoComplete="username" />
            </label>
            <button type="submit" className="gbtn light wide" disabled={busy || !username.trim()}>Entrar</button>
          </form>
          <p className="gsmall">Solo para desarrollo: todavía no hay contraseñas (el inicio de sesión está pendiente de definir).</p>
          <div className="gquick">
            {SEEDED.map((u) => <button key={u.username} type="button" className="gbtn sm" disabled={busy} onClick={() => enter(u.username)}>@{u.username}</button>)}
          </div>
          <p className="gsmall">Los de arriba existen si corriste <code>npm run db:seed</code>.</p>
        </div>
        <form className="gcard" onSubmit={create}>
          <b className="gcap">Crear un usuario</b>
          <label className="gfield"><span>Nombre de usuario</span>
            <input value={nu.username} onChange={(e) => setNu({ ...nu, username: e.target.value })} placeholder="de 3 a 30 letras, números o _" autoCapitalize="none" />
          </label>
          <label className="gfield"><span>Nombre visible</span>
            <input value={nu.displayName} maxLength={50} onChange={(e) => setNu({ ...nu, displayName: e.target.value })} />
          </label>
          <button type="submit" className="gbtn wide" disabled={busy || !nu.username.trim() || !nu.displayName.trim()}>Crear y entrar</button>
        </form>
        {err && <p className="gerr" role="alert">{err}</p>}
      </div>
    </div>
  );
}
