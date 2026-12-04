// Límite de pedidos: hasta `max` por clave (un usuario o una IP) en el último minuto; los que pasan dan 429. En memoria,
// por instancia del servidor.
import { HttpException, HttpStatus } from '@nestjs/common';

const MINUTE = 60_000;

export class Limit {
  private readonly hits = new Map<string, number[]>();
  private swept = 0;

  constructor(private readonly max: number) {}

  check(key: string, now = Date.now()) {
    if (now - this.swept > MINUTE) {
      this.swept = now;
      for (const [k, v] of this.hits) if (v[v.length - 1] <= now - MINUTE) this.hits.delete(k);
    }
    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - MINUTE);
    if (recent.length >= this.max) {
      const retryAfter = Math.ceil((recent[0] + MINUTE - now) / 1000);
      throw new HttpException({ code: 'too_many', message: 'Demasiados pedidos seguidos. Esperá un momento.', retryAfter }, HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.hits.set(key, recent);
  }

  clear() {
    this.hits.clear();
  }
}
