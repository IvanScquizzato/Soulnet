// Buscar vacío (docs/busqueda.md): tus búsquedas recientes (solo con cuenta) y los atajos. Nada más: no recomienda nada.
import { useEffect, useState } from 'react';
import { AFX } from '@soulnet/model/constants';
import { cleanSearch } from '@soulnet/model/search';
import { I } from '../app/ui.jsx';
import { Colors, Fonts, Move, Shapes } from './bits.jsx';
import { summary } from './labels.js';
import { useNames } from './names.js';
import { dropRecent, dropRecents, loadRecents, onRecents, startSearch } from './state.js';

function Recents() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let off = false;
    loadRecents().then((l) => { if (!off) setList(l); });
    const un = onRecents(setList);
    return () => { off = true; un(); };
  }, []);
  const rows = (list || []).map((r) => ({ r, s: cleanSearch(r.p) }));
  useNames(rows.map((x) => x.s));
  if (!list) return null;
  return (
    <section className="ssec" aria-label="Recientes">
      <div className="ssec-h"><span className="gcap">Recientes</span>{rows.length > 0 && <button type="button" className="sclear" onClick={dropRecents}>Borrar todo</button>}</div>
      {!rows.length && <p className="gp">Tus búsquedas aparecen acá. Solo se guardan en este dispositivo.</p>}
      {rows.map(({ r, s }) => (
        <div className="srec" key={JSON.stringify(r.p)}>
          <button type="button" onClick={() => startSearch(r.p)}>
            {I.clock}
            <span className="srow-t"><b>{s.q || 'Sin texto'}</b><small>{summary(s)}</small></span>
          </button>
          <button type="button" className="gib" aria-label={`Quitar de las recientes: ${s.q || summary(s)}`} onClick={() => dropRecent(r)}>{I.close}</button>
        </div>
      ))}
    </section>
  );
}

const Cut = ({ title, children }) => <section className="ssec" aria-label={title}><div className="ssec-h"><span className="gcap">{title}</span></div>{children}</section>;

export default function Empty({ tab, me }) {
  const by = (id) => (o) => startSearch({ tab, [id]: o });
  return (
    <div className="sempty">
      {me && <Recents />}
      <Cut title="Buscar por color"><Colors size={34} onPick={by('colores')} /></Cut>
      <Cut title="Buscar por tipografía"><Fonts size={64} onPick={by('fuente')} /></Cut>
      <Cut title="Buscar por forma"><Shapes size={52} onPick={by('forma')} /></Cut>
      <Cut title="Buscar por movimiento">
        <div className="smoves grow-x">{AFX.map(([id, name]) => <button key={id} type="button" onClick={() => by('movimiento')(id)}><Move fx={id} />{name}</button>)}</div>
      </Cut>
    </div>
  );
}
