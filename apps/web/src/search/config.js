// Números ajustables de la búsqueda en el cliente (docs/busqueda.md). Los del servidor están en apps/api/src/search/config.ts.
export const SEARCH = {
  suggestMs: 250, // sin escribir, antes de pedir sugerencias
  recents: 10, // búsquedas recientes que se recuerdan
  maxResults: 500, // resultados por búsqueda (los corta el servidor)
  pageSize: 20,
  gridSize: 24, // en Estilos y en la cuadrícula de Posts
  profileScale: 0.75, // cuánto se achica una tarjeta de perfil
  sampleH: 150, // el alto de la muestra de un estilo
};

// Los filtros que la fila sugiere en cada pestaña, sin activar ('orden' no es un filtro, pero va ahí).
export const SUGGESTED = {
  posts: ['orden', 'fecha', 'fuente', 'tiene', 'colores', 'movimiento'],
  perfiles: ['orden', 'relacion', 'seguidores', 'colores', 'fuente'],
  estilos: ['orden', 'tipo', 'colores', 'fuente', 'forma'],
};
