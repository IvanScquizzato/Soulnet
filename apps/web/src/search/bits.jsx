// Piezas de la búsqueda: las muestras que se tocan (colores, tipografías, formas, movimiento) y el usuario y el estilo en
// chico (sugerencias). Se elige tocando, nunca escribiendo valores.
import { AFXK, FONTS, SHAPES, fontStack } from '@soulnet/model/constants';
import { SEARCH_COLORS } from '@soulnet/model/search';
import { clipOf } from '@soulnet/model/shapes';
import { styleOf } from '../app/convert.js';
import { ref, src, useFiles } from '../app/files.js';
import { Avatar, I, StyleTile, initials } from '../app/ui.jsx';

// `on`: los elegidos. Sin él (los atajos de Buscar vacío), son botones que buscan.
const pressed = (on, id) => (on ? { 'aria-pressed': on.includes(id) ? 'true' : 'false' } : {});

export function Colors({ on, onPick, size = 32 }) {
  return (
    <div className="scol grow-x">
      {SEARCH_COLORS.map(([id, name, hex]) => (
        <button key={id} type="button" aria-label={name} title={name} {...pressed(on, id)} onClick={() => onPick(id)}>
          <i style={{ width: size, height: size, background: hex, color: id === 'blanco' || id === 'amarillo' ? '#141418' : '#fff' }}>{on && on.includes(id) ? I.check : null}</i>
        </button>
      ))}
    </div>
  );
}

export function Fonts({ on, onPick, size = 60 }) {
  return (
    <div className="sfon grow-x">
      {FONTS.map(([id, name]) => (
        <button key={id} type="button" style={{ width: size + 8 }} {...pressed(on, id)} onClick={() => onPick(id)}>
          <i style={{ width: size, height: size, fontFamily: fontStack(id), fontSize: Math.round(size * 0.4) }} aria-hidden="true">Aa</i>
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}

export function Shapes({ on, onPick, size = 48 }) {
  return (
    <div className="sshp grow-x">
      {SHAPES.map(([id, name]) => (
        <button key={id} type="button" aria-label={name} title={name} style={{ width: size, height: size }} {...pressed(on, id)} onClick={() => onPick(id)}>
          <i style={{ width: size * 0.46, height: size * 0.46, clipPath: clipOf(id) }} />
        </button>
      ))}
    </div>
  );
}

// El ícono de un efecto: una figura que hace ese movimiento (quieta con "reducir movimiento").
export const Move = ({ fx }) => (AFXK.includes(fx) ? <i className={'smv ' + fx} aria-hidden="true" /> : null);

// Opciones de texto, en filas que se acomodan solas.
export function Pills({ options, on, onPick, label, icon }) {
  return (
    <div className="spills" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" {...pressed(on, id)} onClick={() => onPick(id)}>{icon && icon(id)}{name}</button>
      ))}
    </div>
  );
}

// El avatar de un usuario con la forma de su versión de perfil.
export function ShapedAvatar({ user, size = 36 }) {
  useFiles();
  const s = user.look ? styleOf(user.look).s : null;
  if (!s) return <Avatar user={user} size={size} />;
  const url = src(ref(user.avatar), true);
  return (
    <span className="gav" aria-hidden="true" style={{ width: size, height: size, borderRadius: 0, clipPath: clipOf(s.avShape), background: url ? `center/cover url("${url}")` : s.accent, color: s.text, fontSize: Math.round(size * 0.36) }}>
      {!url && initials(user.displayName)}
    </span>
  );
}
export const SmallStyle = ({ look, size = 36 }) => <StyleTile s={look ? styleOf(look).s : null} size={size} />;

// Una fila de una lista (sugerencias): se toca sin sacar el foco del campo, así el teclado no se cierra antes.
export function Row({ icon, title, sub, onClick, strong }) {
  return (
    <button type="button" className={'srow' + (strong ? ' strong' : '')} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <span className="srow-i">{icon}</span>
      <span className="srow-t"><b>{title}</b>{sub && <small>{sub}</small>}</span>
    </button>
  );
}
