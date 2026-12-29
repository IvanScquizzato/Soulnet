// OpenTelemetry (docs/tecnologia.md, "Observabilidad"). Se carga antes que todo lo demás, con
// `node --import ./dist/instrumentation.js`: el servidor es ESM y lo que se importa antes no queda instrumentado.
// Se configura con las variables estándar OTEL_* (.env.example). Sin OTEL_EXPORTER_OTLP_ENDPOINT no se inicia nada: la API
// funciona igual y no exporta. Cada servicio que se agregue usa este mismo archivo con su propio OTEL_SERVICE_NAME.
import 'dotenv/config';
import { register } from 'node:module';

const env = process.env;

if (env.OTEL_EXPORTER_OTLP_ENDPOINT && env.OTEL_SDK_DISABLED !== 'true') {
  env.OTEL_SERVICE_NAME ||= 'soulnet-api';
  if (env.NODE_ENV === 'production') {
    env.OTEL_TRACES_SAMPLER ||= 'parentbased_traceidratio';
    env.OTEL_TRACES_SAMPLER_ARG ||= '0.1'; // ajustable: el 10% de las trazas
  }

  // Para poder instrumentar lo que se importa como ESM. Solo pasa por acá lo que se va a instrumentar.
  const { createAddHookMessageChannel } = await import('import-in-the-middle');
  const { registerOptions, waitForAllMessagesAcknowledged } = createAddHookMessageChannel();
  register('import-in-the-middle/hook.mjs', import.meta.url, registerOptions);

  const { NodeSDK, resources } = await import('@opentelemetry/sdk-node');
  const { instrumentations } = await import('./otel.js');
  const sdk = new NodeSDK({
    resource: resources.defaultResource().merge(resources.resourceFromAttributes({ 'deployment.environment': env.NODE_ENV || 'development' })),
    instrumentations: instrumentations(),
  });
  sdk.start();
  await waitForAllMessagesAcknowledged();

  // al apagarse, manda lo que falte (NestJS cierra la aplicación con las mismas señales y después termina el proceso)
  const { onShutdown } = await import('./shutdown.js');
  onShutdown(() => sdk.shutdown());
}
