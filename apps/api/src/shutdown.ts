// Lo que hay que hacer antes de que el proceso termine y no es de ningún módulo de NestJS: mandar las trazas, métricas y
// logs pendientes. Lo registra instrumentation.ts (que se carga antes que la aplicación) y lo corre telemetry.module.ts.
let last: (() => Promise<unknown>) | null = null;

export const onShutdown = (f: () => Promise<unknown>) => { last = f; };

// Si no se puede mandar (por ejemplo, porque el colector no está), el servidor se apaga igual.
export async function runShutdown(limitMs = 3000) {
  if (!last) return;
  const f = last;
  last = null;
  await Promise.race([f().catch(() => {}), new Promise((r) => setTimeout(r, limitMs).unref())]);
}
