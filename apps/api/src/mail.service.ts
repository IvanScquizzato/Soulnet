// Envío de emails por SMTP: cambiar de proveedor es cambiar la configuración (SMTP_URL). En desarrollo, Mailpit
// (docker-compose.yml; bandeja en http://localhost:8025).
// TODO(producto): el proveedor de emails en producción está pendiente en docs/cuentas.md.
import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { inSpan } from './telemetry.js';

@Injectable()
export class MailService {
  async sendCode(email: string, code: string) {
    // a la consola y no al log: los logs también salen por OTLP, y no llevan emails ni códigos
    if (!config.production) console.log(`Código para ${email}: ${code}`);
    await inSpan('soulnet.auth.email', () =>
      this.send(
        email,
        'Tu código para entrar a Soulnet',
        `Tu código para entrar a Soulnet es ${code}. Vence en 10 minutos. Si no lo pediste, ignorá este mensaje.`,
      ),
    );
  }

  private async send(to: string, subject: string, text: string) {
    if (!config.smtpUrl) throw new Error('Falta la variable de entorno SMTP_URL');
    await nodemailer.createTransport(config.smtpUrl).sendMail({ from: config.mailFrom, to, subject, text });
  }
}
