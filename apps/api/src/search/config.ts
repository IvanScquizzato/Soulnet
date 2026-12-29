// Los números ajustables de la búsqueda (docs/busqueda.md). Van todos acá. Los de los rasgos (cuánto tiene que pesar un
// color, por ejemplo) están en packages/model/src/traits.js: si cambian, hay que recalcularlos en todas las versiones.

export const SEARCH = {
  pageSize: 20,
  gridSize: 24, // en Estilos y en la cuadrícula de Posts, para llenar las dos columnas
  maxResults: 500, // por búsqueda
  suggestions: 3, // de perfiles y de estilos
  requestsPerMinute: 60, // por usuario (o por IP, sin cuenta)
  suggestionsPerMinute: 120,

  // ---------- relevancia ----------
  postPoints: 0.3, // × (1 + esto × ln(1 + puntos))
  bio: 0.5, // cuánto vale lo que coincide en la bio, contra el parecido del nombre
  followers: 0.2, // × (1 + esto × ln(1 + seguidores))
  saves: 0.2, // × (1 + esto × ln(1 + guardados))

  // ---------- parecidos ----------
  similar: { max: 2000, min: 0.5 }, // las versiones más parecidas, con parecido de al menos `min`
};
