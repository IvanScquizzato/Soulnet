// Las rutas de la búsqueda (docs/busqueda.md, "API"). Son públicas; los filtros que dependen de quién mira responden 401
// `no_session` sin sesión. Los parámetros pasan por cleanSearch() de @soulnet/model, la misma función que usa el cliente
// para leer su ruta: lo desconocido se descarta, sin error.
import { Controller, Get, Injectable, Ip, Query, UnauthorizedException } from '@nestjs/common';
import { cleanSearch, cleanText, needsMe } from '@soulnet/model';
import { Me, Public } from '../auth.js';
import { Limit } from '../limit.js';
import { FILES_EXTRA } from '../signer.js';
import { Known } from '../versions.js';
import { SEARCH } from './config.js';
import type { Search } from './queries.js';
import { SearchService } from './search.service.js';

type Params = Record<string, unknown>;

// Por usuario o, sin cuenta, por IP.
@Injectable()
export class SearchLimit {
  readonly searches = new Limit(SEARCH.requestsPerMinute);
  readonly suggestions = new Limit(SEARCH.suggestionsPerMinute);
}

const who = (me: string | undefined, ip: string) => (me ? `u:${me}` : `ip:${ip}`);

@Public()
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService, private readonly limit: SearchLimit) {}

  @Get('posts')
  posts(@Query() p: Params, @Known() known: Set<number>, @Ip() ip: string, @Me() me?: string) {
    return this.list('posts', p, known, ip, me);
  }

  @Get('users')
  users(@Query() p: Params, @Known() known: Set<number>, @Ip() ip: string, @Me() me?: string) {
    return this.list('perfiles', p, known, ip, me);
  }

  @Get('styles')
  styles(@Query() p: Params, @Known() known: Set<number>, @Ip() ip: string, @Me() me?: string) {
    return this.list('estilos', p, known, ip, me);
  }

  // Hasta 3 perfiles y 3 estilos cuyo nombre empieza con lo escrito.
  @Get('suggest')
  async suggest(@Query() p: Params, @Known() known: Set<number>, @Ip() ip: string, @Me() me?: string) {
    this.limit.suggestions.check(who(me, ip));
    const { uses, ...r } = await this.search.suggest(cleanText(p.q), me);
    return this.withVersions(r, known, uses);
  }

  private async list(tab: Search['tab'], p: Params, known: Set<number>, ip: string, me?: string) {
    this.limit.searches.check(who(me, ip));
    const s = cleanSearch({ ...p, tab }) as Search;
    if (!me && needsMe(s)) throw new UnauthorizedException({ code: 'no_session', message: 'Para usar este filtro hay que entrar.' });
    const cursor = typeof p.cursor === 'string' ? p.cursor : undefined;
    const { uses, ...r } = tab === 'posts' ? await this.search.posts(s, cursor, me) : tab === 'perfiles' ? await this.search.users(s, cursor, me) : await this.search.styles(s, cursor, me);
    return this.withVersions(r, known, uses);
  }

  private async withVersions<T extends object>(r: T, known: Set<number>, uses: unknown[]) {
    const v = await this.search.versionsFor(known, uses);
    return { ...r, versions: v.versions, [FILES_EXTRA]: v.extra };
  }
}
