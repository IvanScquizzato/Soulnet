// Los spans y las métricas propios (docs/tecnologia.md, "Observabilidad"). Usa solo la API de OpenTelemetry: si el SDK no
// está configurado (instrumentation.ts), no hace nada.
// Datos personales: los atributos de los spans nunca llevan emails, textos, nombres de archivos, códigos ni tokens (los
// usuarios y los posts, solo por su id); los de las métricas, solo valores de una lista corta (nada de ids).
import { Attributes, Histogram, ROOT_CONTEXT, Span, SpanStatusCode, TimeInput, context, metrics, trace } from '@opentelemetry/api';
import { RPCType, getRPCMetadata } from '@opentelemetry/core';

const NAME = 'soulnet';
const tracer = () => trace.getTracer(NAME);

// De un error se guarda solo de qué tipo es: su mensaje puede traer datos personales (el error entero va al log).
const failed = (s: Span, e: unknown) => {
  const x = e as { code?: unknown; name?: unknown } | null;
  s.setAttribute('error.type', String(x?.code ?? x?.name ?? 'Error'));
  s.setStatus({ code: SpanStatusCode.ERROR });
};

// Corre `f` dentro de un span. `root`: como traza propia (el proceso programado).
export async function inSpan<T>(name: string, f: (span: Span) => Promise<T> | T, o: { attributes?: Attributes; root?: boolean } = {}): Promise<T> {
  return tracer().startActiveSpan(name, { attributes: o.attributes }, o.root ? ROOT_CONTEXT : context.active(), async (s) => {
    try {
      return await f(s);
    } catch (e) {
      failed(s, e);
      throw e;
    } finally {
      s.end();
    }
  });
}

// Un span de algo que ya pasó (lo que hizo un worker thread), dentro del span actual.
export function pastSpan(name: string, start: TimeInput, end: TimeInput, attributes?: Attributes) {
  tracer().startSpan(name, { startTime: start, attributes }, context.active()).end(end);
}

// La ruta del pedido actual, con su plantilla. La de los handlers de NestJS la pone la instrumentación de Express; las de
// Better Auth las resuelve él mismo, así que las avisa auth.config.ts.
export function setRoute(route: string) {
  const m = getRPCMetadata(context.active());
  if (m?.type === RPCType.HTTP) m.route = route;
}

// ---------- métricas ----------
// Se crean al usarlas por primera vez: a esa altura el SDK, si hay, ya está configurado.
const once = <T>(f: () => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};
const seconds = (name: string, description: string, max: number) =>
  once(() => {
    const b = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60].filter((x) => x <= max);
    return metrics.getMeter(NAME).createHistogram(name, { description, unit: 's', advice: { explicitBucketBoundaries: b } });
  });

export type BatchStep = 'candidatos' | 'espera_hilo' | 'calculo' | 'guardar';
const batchStep = seconds('soulnet.feed.lote.duracion', 'Duración de cada paso al armar un lote de la feed', 5);
const batches = once(() => metrics.getMeter(NAME).createCounter('soulnet.feed.lotes', { description: 'Lotes servidos desde el principio, nuevos o reutilizados' }));
const search = seconds('soulnet.search.duracion', 'Duración de cada búsqueda, por pestaña y orden', 5);
const job = seconds('soulnet.programado.duracion', 'Duración de cada tarea del proceso programado', 60);

const record = (h: () => Histogram, ms: number, attributes: Attributes) => h().record(Math.max(0, ms) / 1000, attributes);

export const metric = {
  batchStep: (paso: BatchStep, ms: number) => record(batchStep, ms, { paso }),
  batch: (reutilizado: boolean) => batches().add(1, { reutilizado }),
  job: (tarea: string, ms: number) => record(job, ms, { tarea }),
  search: (pestana: string, orden: string, ms: number) => record(search, ms, { pestana, orden }),
  // cuántos cálculos esperan un hilo; devuelve cómo dejar de medirlo
  queue: (size: () => number) => {
    const g = metrics.getMeter(NAME).createObservableGauge('soulnet.feed.cola', { description: 'Cálculos de la feed que esperan un hilo' });
    const f = (r: { observe: (v: number) => void }) => r.observe(size());
    g.addCallback(f);
    return () => g.removeCallback(f);
  },
};
