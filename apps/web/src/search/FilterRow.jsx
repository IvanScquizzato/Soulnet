// La fila de filtros (docs/busqueda.md, "Filtros"): "Filtros", los activos (blancos, con su resumen y un "×" que los quita)
// y los que se sugieren en la pestaña. Se desliza de costado. Tocar uno abre una hoja con solo ese.
import { countFilters, filterOf, filtersOf } from '@soulnet/model/search';
import { I } from '../app/ui.jsx';
import { SUGGESTED } from './config.js';
import { colorHex, filterText, likeText, orderText, ownOrder } from './labels.js';

function Active({ text, dots, onOpen, onClear }) {
  return (
    <span className="sact">
      <button type="button" onClick={onOpen}>
        {dots && <span className="sdots" aria-hidden="true">{dots.map((c) => <i key={c} style={{ background: c }} />)}</span>}
        {text}
      </button>
      <button type="button" className="sact-x" aria-label={`Quitar: ${text}`} onClick={onClear}>{I.close}</button>
    </span>
  );
}

// onOpen(id): la hoja de ese filtro (null: la completa). onClear(id): lo quita.
export default function FilterRow({ s, onOpen, onClear }) {
  const n = countFilters(s);
  const on = filtersOf(s.tab).filter((d) => s.f[d.id]);
  const rest = SUGGESTED[s.tab].filter((id) => (id === 'orden' ? !ownOrder(s) : !s.f[id]));
  return (
    <div className="sfilters" role="toolbar" aria-label="Filtros">
      <button type="button" className="spill gbar" onClick={() => onOpen(null)} aria-label={n ? `Filtros: ${n} ${n === 1 ? 'activo' : 'activos'}` : 'Filtros'}>
        {I.sliders}Filtros{n > 0 && <b>{n}</b>}
      </button>
      {ownOrder(s) && <Active text={orderText(s)} onOpen={() => onOpen('orden')} onClear={() => onClear('orden')} />}
      {s.like && <Active text={likeText(s)} onOpen={() => onOpen('like')} onClear={() => onClear('like')} />}
      {on.map((d) => (
        <Active key={d.id} text={filterText(s, d)} dots={d.id === 'colores' ? s.f.colores.map((c) => colorHex[c]) : null} onOpen={() => onOpen(d.id)} onClear={() => onClear(d.id)} />
      ))}
      {rest.map((id) => (
        <button key={id} type="button" className="spill gbar" onClick={() => onOpen(id)}>{id === 'orden' ? 'Orden' : filterOf(s.tab, id).name}{I.down}</button>
      ))}
    </div>
  );
}
