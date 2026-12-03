// Observabilidad dentro de NestJS (docs/tecnologia.md): los logs en JSON con pino, el span de cada handler y el cierre.
// El SDK de OpenTelemetry lo inicia instrumentation.ts, antes que la aplicación.
import { CallHandler, ExecutionContext, Injectable, Module, NestInterceptor, OnApplicationShutdown } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { from, lastValueFrom } from 'rxjs';
import { config } from './config.js';
import { runShutdown } from './shutdown.js';
import { inSpan } from './telemetry.js';

// Solo avisos y errores: de cada pedido ya queda su traza. Las líneas no llevan el pedido (sus encabezados traen la cookie
// de la sesión): con trace_id y span_id, que agrega la instrumentación de pino, se llega a él.
export const logOptions = () => ({ level: config.logLevel, autoLogging: false, quietReqLogger: true });

// Un span por handler ("FeedController.get"), con todo lo que hace adentro.
@Injectable()
export class HandlerSpan implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    return from(inSpan(`${ctx.getClass().name}.${ctx.getHandler().name}`, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}

@Injectable()
class Flush implements OnApplicationShutdown {
  onApplicationShutdown() {
    return runShutdown();
  }
}

@Module({
  imports: [LoggerModule.forRoot({ pinoHttp: logOptions() })],
  providers: [{ provide: APP_INTERCEPTOR, useClass: HandlerSpan }, Flush],
})
export class TelemetryModule {}
