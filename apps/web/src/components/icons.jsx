// Íconos del pie del post. Son los mismos en la feed, en las respuestas, en el perfil y en la vista previa del editor.
const sv = (d, extra = {}) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...extra}>{d}</svg>
);

export const FOOT = {
  reply: sv(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />),
  // Citar: comillas
  quote: sv(<><path d="M5 11h4v5H5zM5 11c0-3 1.2-4.6 3.6-5.2" /><path d="M14 11h4v5h-4zM14 11c0-3 1.2-4.6 3.6-5.2" /></>),
  heart: (on) => sv(<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />, on ? { fill: 'currentColor' } : {}),
  drop: sv(<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />),
  share: sv(<><path d="M12 3v12M7 8l5-5 5 5" /><path d="M5 14v6h14v-6" /></>),
};

// El pie del post tal como se ve, sin acciones (en la vista previa del editor: se ve igual pero no funciona).
export function StillActions({ replies = 0, quotes = 0, likes = 0 }) {
  return (
    <div className="pa still" aria-hidden="true">
      <span>{FOOT.reply}<b>{replies}</b></span>
      <span>{FOOT.quote}<b>{quotes}</b></span>
      <span>{FOOT.heart(false)}<b>{likes}</b></span>
      <span>{FOOT.drop}<b>Estilo</b></span>
      <span className="sq">{FOOT.share}</span>
    </div>
  );
}
