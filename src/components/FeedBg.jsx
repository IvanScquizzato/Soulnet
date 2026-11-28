import { forwardRef, memo } from 'react';
import { feedShapeCss } from '../render/look.js';

// Fondo de la pantalla de la feed: fijo, detrás de todo. Recibe las formas ya interpoladas.
const FeedBg = memo(forwardRef(function FeedBg({ shapes, w, h, assets }, ref) {
  return (
    <div className="fbg" ref={ref} aria-hidden="true">
      {shapes.map((l, i) => (
        <div key={i} style={feedShapeCss(l, w, h, assets)}>{l.kind === 'text' ? l.text : null}</div>
      ))}
    </div>
  );
}));
export default FeedBg;
