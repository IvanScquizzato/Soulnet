// Observabilidad (docs/tecnologia.md): qué trazas, métricas y logs salen, y que no lleven datos personales.
import { readMetrics, sdk, spans } from './otel.memory.js';
import { EventEmitter } from 'node:events';
import { SpanKind } from '@opentelemetry/api';
import { Writable } from 'node:stream';
import nodemailer from 'nodemailer';
import { pinoHttp } from 'pino-http';
import { FeedJobs } from '../src/feed/jobs.js';
import { MailService } from '../src/mail.service.js';
import { logOptions } from '../src/telemetry.module.js';
import { as, Ctx, makeApp, newPost, newStyle, reset, user, withCookie } from './helpers.js';

let c: Ctx;
beforeAll(async () => { c = await makeApp(); });
afterAll(async () => {
  await c.app.close();
  await sdk.shutdown();
});
beforeEach(async () => {
  await reset(c);
  spans.reset();
});

type Span = ReturnType<typeof spans.getFinishedSpans>[number];
const named = (name: string) => spans.getFinishedSpans().filter((s) => s.name === name);
const one = (name: string) => {
  const l = named(name);
  expect([name, l.length]).toEqual([name, 1]);
  return l[0];
};
const parentOf = (s: Span) => spans.getFinishedSpans().find((x) => x.spanContext().spanId === s.parentSpanContext?.spanId);

// beto ve los posts de ana
async function world() {
  const a = await user(c, 'ana');
  const b = await user(c, 'beto');
  const s = await newStyle(c, a);
  const p = await newPost(c, a, s.versions[0].id, { text: [{ t: 'un texto muy secreto', s: 'base' }] });
  return { a, b, s, p };
}

describe('trazas', () => {
  it('un GET /feed que arma un lote produce soulnet.feed.lote con sus pasos como hijos, dentro de la traza del pedido', async () => {
    const { b } = await world();
    spans.reset();
    expect((await as(c, b).get('/feed')).body.items).toHaveLength(1);
    const lote = one('soulnet.feed.lote');
    expect(lote.attributes).toMatchObject({ reutilizado: false, candidatos: 1, posts: 1 });
    for (const k of ['candidatos', 'espera_hilo', 'calculo', 'guardar']) expect(parentOf(one(`soulnet.feed.${k}`))).toBe(lote);
    expect(one('soulnet.feed.candidatos').attributes).toMatchObject({ ventana_dias: 0, 'fuente.following': 0, 'fuente.yourStyles': 0, 'fuente.popular': 1, 'fuente.fresh': 1 });
    const calc = one('soulnet.feed.calculo');
    expect(calc.attributes.puntaje_ms).toBeGreaterThanOrEqual(0);
    expect(calc.attributes.reordenamiento_ms).toBeGreaterThanOrEqual(0);
    // hasta el pedido HTTP, pasando por el handler
    const handler = parentOf(lote)!;
    expect(handler.name).toBe('FeedController.get');
    const http = parentOf(handler)!;
    expect(http.attributes['http.request.method']).toBe('GET');
    expect(http.kind).toBe(SpanKind.SERVER); // (el cliente del test también tiene su span, que es el de arriba)
    expect(new Set([lote, calc, handler, http].map((s) => s.spanContext().traceId)).size).toBe(1);
    // y las consultas, adentro de su paso
    expect(spans.getFinishedSpans().some((s) => s.name.startsWith('prisma:') && parentOf(s)?.name === 'soulnet.feed.candidatos')).toBe(true);

    spans.reset();
    await as(c, b).get('/feed');
    expect(one('soulnet.feed.lote').attributes).toMatchObject({ reutilizado: true });
    expect(named('soulnet.feed.calculo')).toEqual([]);
  });

  it('cada búsqueda es un span, con la espera y el cálculo del hilo si es de parecidos, y sin nada de lo buscado', async () => {
    const { b, p } = await world();
    spans.reset();
    await as(c, b).get(`/search/posts?q=muy+secreto&de=ana&colores=rojo&coloresModo=cualquiera&like=${p.styleVersion}`);
    await as(c, b).get('/search/users?q=ana');
    await as(c, b).get('/search/styles');
    await as(c, b).get('/search/suggest?q=ana');
    const posts = one('soulnet.search.posts');
    expect(posts.attributes).toEqual({ filtros: 3, texto: true, orden: 'parecidos', parecidos: true, parecidas: 1, resultados: 0 });
    for (const k of ['espera_hilo', 'calculo']) expect(parentOf(one(`soulnet.search.${k}`))).toBe(posts);
    expect(parentOf(posts)!.name).toBe('SearchController.posts');
    expect(one('soulnet.search.users').attributes).toEqual({ filtros: 0, texto: true, orden: 'relevantes', parecidos: false, resultados: 1 });
    expect(one('soulnet.search.styles').attributes).toMatchObject({ filtros: 0, texto: false, orden: 'guardados', resultados: 1 });
    expect(one('soulnet.search.suggest').attributes).toEqual({ perfiles: 1, estilos: 0 });
  });

  it('cada tarea del proceso programado es una traza propia', async () => {
    await world();
    spans.reset();
    await c.app.get(FeedJobs).run();
    const roots = ['puntos', 'memoria', 'instantanea', 'limpieza', 'muestras', 'vectores'].map((k) => one(`soulnet.programado.${k}`));
    expect(roots.every((s) => !s.parentSpanContext)).toBe(true);
    expect(new Set(roots.map((s) => s.spanContext().traceId)).size).toBe(6);
  });

  it('firmar URLs y mandar un código tienen su span', async () => {
    const { b } = await world();
    const send = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async () => ({}) } as any);
    const print = vi.spyOn(console, 'log').mockImplementation(() => {});
    await c.app.get(MailService).sendCode('ana@secreto.test', '123456');
    expect(one('soulnet.auth.email').attributes).toEqual({});
    send.mockRestore();
    print.mockRestore();
    const f = await as(c, b).post('/files', { kind: 'image', mime: 'image/png', size: 3 });
    await fetch(f.body.upload.url, { method: 'PUT', headers: f.body.upload.headers, body: new Uint8Array([1, 2, 3]) });
    await as(c, b).post(`/files/${f.body.file.id}/complete`, { width: 1, height: 1 });
    await as(c, b).patch('/me', { avatarId: f.body.file.id });
    spans.reset();
    await as(c).get('/users/beto');
    expect(one('soulnet.files.firmar').attributes).toEqual({ urls: 1 });
  });
});

describe('datos personales', () => {
  const SECRETS = ['@soulnet.test', 'secreto', '654321', 'ya29.token', 'soulnet.session_token=', 'users/ana', '"ana"', '8.8.4.4'];

  it('ningún atributo lleva emails, textos, códigos, tokens, @usuarios ni IPs; las métricas no llevan ids', async () => {
    const { a, b, p } = await world();
    await as(c, b).get('/feed');
    await as(c, b).get('/users/ana');
    await as(c, b).get('/users/ana/posts?limit=3');
    await withCookie(c, undefined, '8.8.4.4').get('/auth/callback/google?code=ya29.token&state=secreto');
    const x = withCookie(c, undefined, '8.8.4.4');
    await x.post('/auth/sign-in/email-otp', { email: 'ana@soulnet.test', otp: '654321' });
    await as(c, b).post('/posts', { styleVersionId: 'x', text: [{ t: 'secreto', s: 'base' }] });
    for (const t of ['posts', 'users', 'styles', 'suggest']) await as(c, b).get(`/search/${t}?q=${encodeURIComponent('"muy secreto"')}&de=ana`);
    await c.app.get(FeedJobs).run();

    for (const s of spans.getFinishedSpans()) {
      const all = JSON.stringify([s.name, s.attributes, s.events, s.status]);
      for (const k of SECRETS) expect([s.name, all.includes(k) ? all : '']).toEqual([s.name, '']);
    }

    const ms = await readMetrics();
    const names = ms.map((m) => m.descriptor.name);
    for (const k of ['http.server.request.duration', 'soulnet.feed.lote.duracion', 'soulnet.feed.lotes', 'soulnet.feed.cola', 'soulnet.programado.duracion', 'soulnet.search.duracion']) expect(names).toContain(k);
    const attrs = JSON.stringify(ms.map((m) => [m.descriptor.name, m.dataPoints.map((d) => d.attributes)]));
    for (const k of [...SECRETS, a, b, p.id]) expect([k, attrs.includes(k)]).toEqual([k, false]);
    // cada ruta, con su plantilla (también las de Better Auth)
    const routes = new Set(ms.find((m) => m.descriptor.name === 'http.server.request.duration')!.dataPoints.map((d) => d.attributes['http.route']));
    for (const r of ['/feed', '/users/:username/posts', '/auth/sign-in/email-otp', '/auth/callback/:id']) expect([...routes]).toContain(r);
    const steps = ms.find((m) => m.descriptor.name === 'soulnet.feed.lote.duracion')!.dataPoints.map((d) => d.attributes.paso);
    expect([...new Set(steps)].sort()).toEqual(['calculo', 'candidatos', 'espera_hilo', 'guardar']);
    const searches = ms.find((m) => m.descriptor.name === 'soulnet.search.duracion')!.dataPoints.map((d) => d.attributes);
    expect(searches).toContainEqual({ pestana: 'estilos', orden: 'relevantes' });
  });

  it('un error dentro de un span guarda solo de qué tipo es', async () => {
    const send = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async () => { throw Object.assign(new Error('550 no existe ana@secreto.test'), { code: 'EENVELOPE' }); } } as any);
    const print = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(c.app.get(MailService).sendCode('ana@secreto.test', '1')).rejects.toThrow('550');
    send.mockRestore();
    print.mockRestore();
    const s = one('soulnet.auth.email');
    expect(s.attributes).toEqual({ 'error.type': 'EENVELOPE' });
    expect(s.events).toEqual([]);
    expect(s.status.message).toBeUndefined();
  });
});

describe('logs', () => {
  it('son JSON, solo avisos y errores, sin el pedido ni su cookie', () => {
    const lines: string[] = [];
    const out = new Writable({ write(x, _e, cb) { lines.push(String(x)); cb(); } });
    const mw = pinoHttp(logOptions(), out);
    const req: any = { method: 'GET', url: '/users/ana', headers: { cookie: 'soulnet.session_token=abc' }, socket: {} };
    const res: any = Object.assign(new EventEmitter(), { statusCode: 500, getHeaders: () => ({}) });
    mw(req, res);
    req.log.info('no sale');
    req.log.error({ context: 'Feed', err: new Error('se rompió') }, 'Falló la tarea');
    res.emit('finish'); // del pedido en sí no se loguea nada
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 50, context: 'Feed', msg: 'Falló la tarea', err: { message: 'se rompió' } });
    expect(lines[0]).not.toMatch(/session_token|users/);
  });
});
