// OpenTelemetry con todo guardado en memoria, para mirar qué sale. Se importa antes que la aplicación (como
// instrumentation.ts en el servidor), con la misma instrumentación.
import { createRequire } from 'node:module';
import { NodeSDK, metrics, tracing } from '@opentelemetry/sdk-node';
import { instrumentations } from '../src/otel.js';

export const spans = new tracing.InMemorySpanExporter();
const exporter = new metrics.InMemoryMetricExporter(metrics.AggregationTemporality.CUMULATIVE);
const reader = new metrics.PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });

export const sdk = new NodeSDK({
  autoDetectResources: false,
  spanProcessors: [new tracing.SimpleSpanProcessor(spans)],
  metricReaders: [reader],
  logRecordProcessors: [],
  instrumentations: instrumentations(),
});
sdk.start();
// el módulo `http` queda instrumentado cuando alguien lo pide con require()
createRequire(import.meta.url)('http');

export async function readMetrics() {
  exporter.reset();
  await reader.forceFlush();
  return exporter.getMetrics().flatMap((r) => r.scopeMetrics).flatMap((s) => s.metrics);
}
