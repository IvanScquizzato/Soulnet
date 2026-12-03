// Límite de pedidos a "Para vos" por usuario (docs/feed.md): hasta 30 en el último minuto; los que pasan dan 429.
// En memoria, por instancia del servidor.
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { FEED, MINUTE } from './config.js';

@Injectable()
export class FeedLimit {
  private readonly hits = new Map<string, number[]>();
  private swept = 0;

  check(user: string, now = Date.now()) {
    if (now - this.swept > MINUTE) {
      this.swept = now;
      for (const [k, v] of this.hits) if (v[v.length - 1] <= now - MINUTE) this.hits.delete(k);
    }
    const recent = (this.hits.get(user) ?? []).filter((t) => t > now - MINUTE);
    if (recent.length >= FEED.requestsPerMinute) {
      const retryAfter = Math.ceil((recent[0] + MINUTE - now) / 1000);
      throw new HttpException({ code: 'too_many', message: 'Demasiados pedidos seguidos. Esperá un momento.', retryAfter }, HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.hits.set(user, recent);
  }
}
