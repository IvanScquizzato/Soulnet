// Guardar en la pantalla de creación: nombre del estilo (si es nuevo, prellenado "Mi estilo N") y de la versión (opcional).
// Y lo que hace guardar: crear un estilo con su versión 1 o una versión nueva de uno existente.
import { useState } from 'react';
import { api } from './api.js';
import { cleanFonts } from './convert.js';
import { ensureFile } from './upload.js';
import { Sheet } from './ui.jsx';

// "Mi estilo N": el primer número libre entre tus estilos
export const nextName = (styles) => {
  const names = new Set((styles || []).map((x) => x.name));
  let n = 1;
  while (names.has(`Mi estilo ${n}`)) n++;
  return `Mi estilo ${n}`;
};

// Tus estilos guardados y, si no está entre ellos, el de la versión de la que se parte (para Estilos → Mis estilos).
export async function loadLib(base) {
  const list = (await api.myStyles()).map((x) => x.style);
  if (base && !list.some((x) => x.id === base.styleId)) {
    try { list.unshift(await api.style(base.styleId)); } catch { /* no se puede ver */ }
  }
  for (const x of list) if (x.latest) cleanFonts(x.latest.data); // (pide las fuentes que falten)
  return list;
}

// Los datos de una versión (se recuerdan, para ir y volver entre versiones sin pedirlas de nuevo).
const versions = new Map();
export const forgetVersions = () => versions.clear();
export async function loadVersion(styleId, n) {
  const k = styleId + ':' + n;
  if (!versions.has(k)) versions.set(k, await api.version(styleId, n));
  cleanFonts(versions.get(k).data);
  return versions.get(k);
}

// Crea el estilo (base null) o una versión nueva basada en `base`. Devuelve la versión con sus datos.
export async function saveStyleDoc({ base, doc, name, vname }) {
  // las imágenes de decoración se suben aparte; el estilo guarda solo sus ids
  const images = {};
  for (const [aid, url] of Object.entries(doc.assets)) images[aid] = await ensureFile('image', url);
  if (base) {
    // modificar es tener el estilo: si no lo tenías guardado, queda guardado
    await api.saveStyle(base.styleId);
    return api.createVersion(base.styleId, { basedOn: base.number, data: doc.s, images, ...(vname ? { name: vname } : {}) });
  }
  const st = await api.createStyle({ name, data: doc.s, images, ...(vname ? { versionName: vname } : {}) });
  return api.version(st.id, st.versions[0].number);
}

export default function SaveSheet({ base, type = 'post', initial = '', busy, onSave, onClose }) {
  const [name, setName] = useState(initial);
  const [vname, setVname] = useState('');
  return (
    <Sheet label="Guardar el estilo" onClose={() => !busy && onClose()}>
      <h2 className="gh2">{base ? `Guardar una versión ${type === 'profile' ? 'de perfil' : 'nueva'} de ${base.styleName}` : 'Guardar el estilo nuevo'}</h2>
      {!base && (
        <label className="gfield"><span>Nombre del estilo</span>
          <input value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Por ejemplo: Lavanda" />
        </label>
      )}
      <label className="gfield"><span>Nombre de la versión (opcional)</span>
        <input value={vname} maxLength={40} autoFocus={!!base} onChange={(e) => setVname(e.target.value)} placeholder="Por ejemplo: Con estrellas" />
      </label>
      <p className="gsmall">
        {base
          ? `Se crea una versión nueva del mismo estilo, basada en la ${base.number}, con vos como autor. La versión ${base.number} no cambia. La nueva es privada hasta que ${type === 'profile' ? 'la pongas en tu perfil' : 'publiques un post con ella o la hagas pública'}.`
          : `Se crea la versión 1, con vos como autor original. Es privada hasta que ${type === 'profile' ? 'la pongas en tu perfil' : 'publiques un post con ella o la hagas pública desde Mis estilos'}.`}
      </p>
      <div className="grow2">
        <button type="button" className="gbtn" disabled={busy} onClick={onClose}>Seguir editando</button>
        <button type="button" className="gbtn light" disabled={busy || (!base && !name.trim())} onClick={() => onSave(name.trim(), vname.trim())}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Sheet>
  );
}

// Guardar desde "Editar perfil" (docs/editor-de-perfil.md, "Guardar"): si cambió el estilo se crea una versión de perfil,
// que queda puesta. Si se eligió una que ya existe y es privada, solo se avisa.
export function ProfileSheet({ doc, initial = '', busy, onSave, onClose }) {
  const { base, same } = doc;
  const [name, setName] = useState(initial);
  const [vname, setVname] = useState('');
  const isNew = !same && !base;
  return (
    <Sheet label="Guardar tu perfil" onClose={() => !busy && onClose()}>
      <h2 className="gh2">Guardar tu perfil</h2>
      <p className="gp">
        {same ? <>Queda puesta <b>{base.styleName} · v{base.number}</b> en tu perfil.</>
          : base ? <>Se crea una versión de perfil nueva de <b>{base.styleName}</b>, a partir de la v{base.number}, y queda puesta en tu perfil.</>
            : 'Se crea un estilo nuevo con su versión 1, de perfil, y queda puesta en tu perfil.'}
      </p>
      {isNew && (
        <label className="gfield"><span>Nombre del estilo</span>
          <input value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Por ejemplo: Lavanda" />
        </label>
      )}
      {!same && (
        <label className="gfield"><span>Nombre de la versión (opcional)</span>
          <input value={vname} maxLength={40} onChange={(e) => setVname(e.target.value)} placeholder="Por ejemplo: Nube de azúcar" />
        </label>
      )}
      <p className="gsmall">Al guardar, esta versión pasa a ser pública.</p>
      <div className="grow2">
        <button type="button" className="gbtn" disabled={busy} onClick={onClose}>Seguir editando</button>
        <button type="button" className="gbtn light" disabled={busy || (isNew && !name.trim())} onClick={() => onSave(name.trim(), vname.trim())}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Sheet>
  );
}
