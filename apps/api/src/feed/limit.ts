// Límite de pedidos a "Para vos" por usuario (docs/feed.md): hasta 30 en el último minuto; los que pasan dan 429.
import { Injectable } from '@nestjs/common';
import { Limit } from '../limit.js';
import { FEED } from './config.js';

@Injectable()
export class FeedLimit extends Limit {
  constructor() {
    super(FEED.requestsPerMinute);
  }
}
