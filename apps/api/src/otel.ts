// Qué se instrumenta solo (docs/tecnologia.md, "Observabilidad" → "Trazas automáticas"): un span por pedido HTTP, por
// pedido al almacenamiento S3 y por consulta de Prisma, la demora del event loop y los logs de pino (con el id de la traza,
// y también por OTLP). El span por handler de NestJS lo pone telemetry.module.ts: la instrumentación de OpenTelemetry
// todavía no soporta NestJS 12.
// Datos personales: la dirección de un pedido puede traer un @usuario, el código con el que se vuelve de Google o un texto;
// de cada pedido queda solo su ruta con la plantilla (`http.route`). Tampoco queda la IP de quien pide.
import type { Attributes } from '@opentelemetry/api';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import type { Instrumentation } from '@opentelemetry/instrumentation';
import { PrismaInstrumentation } from '@prisma/instrumentation';

const without = (...keys: string[]): Attributes => Object.fromEntries(keys.map((k) => [k, undefined]));
const INCOMING = without('url.path', 'url.query', 'client.address', 'network.peer.address', 'network.peer.port');
const OUTGOING = without('url.full', 'url.query');
const off = { enabled: false };

export const instrumentations = (): Instrumentation[] => [
  ...getNodeAutoInstrumentations({
    // solo meten ruido
    '@opentelemetry/instrumentation-fs': off,
    '@opentelemetry/instrumentation-dns': off,
    '@opentelemetry/instrumentation-net': off,
    // las consultas ya salen con la de Prisma, y los handlers, con el interceptor
    '@opentelemetry/instrumentation-pg': off,
    '@opentelemetry/instrumentation-nestjs-core': off,
    '@opentelemetry/instrumentation-router': off,
    '@opentelemetry/instrumentation-http': {
      startIncomingSpanHook: () => INCOMING,
      startOutgoingSpanHook: () => OUTGOING,
    },
    '@opentelemetry/instrumentation-undici': { startSpanHook: () => OUTGOING },
    // la de Express queda para saber la ruta de cada pedido; sus spans (uno por middleware) no
    '@opentelemetry/instrumentation-express': { ignoreLayers: [() => true] },
  }),
  new PrismaInstrumentation(),
];
