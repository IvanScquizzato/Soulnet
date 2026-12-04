// Cuentas e inicio de sesión (docs/cuentas.md).
import { CODE_LIMITS } from '../src/auth.config.js';
import { MailService } from '../src/mail.service.js';
import { as, cookiesOf, Ctx, devLogin, makeApp, newPost, newStyle, ORIGIN, reset, user, withCookie } from './helpers.js';

let c: Ctx;
let codes: { email: string; code: string }[] = [];
// Los emails no salen: se anota el código que llevarían.
const catchMail = (x: Ctx) => vi.spyOn(x.app.get(MailService), 'sendCode').mockImplementation(async (email, code) => { codes.push({ email, code }); });
beforeAll(async () => { c = await makeApp(); catchMail(c); });
afterAll(async () => { await c.app.close(); });
beforeEach(async () => { await reset(c); codes = []; ip = newIp(); });

// cada test pide desde su propia IP (los límites de Better Auth son por IP y quedan en memoria)
let ips = 0;
const newIp = () => `10.1.${Math.floor(++ips / 250)}.${(ips % 250) + 1}`;
let ip = '';

const send = (email: string, from = ip) => withCookie(c, undefined, from).post('/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
const enter = (email: string, otp: string, from = ip) => withCookie(c, undefined, from).post('/auth/sign-in/email-otp', { email, otp });
const other = (code: string) => String((Number(code) + 1) % 1e6).padStart(6, '0');
// pasó el tiempo: lo enviado y los códigos quedan `s` segundos más viejos
const pass = async (s: number) => {
  await c.db.$executeRaw`UPDATE "CodeSend" SET "sentAt" = "sentAt" - make_interval(secs => ${s})`;
  await c.db.$executeRaw`UPDATE "Verification" SET "expiresAt" = "expiresAt" - make_interval(secs => ${s})`;
};

// Entra con un código por email y devuelve la cookie.
async function byEmail(email: string) {
  expect((await send(email)).status).toBe(200);
  const r = await enter(email, codes.at(-1)!.code);
  expect(r.status).toBe(200);
  return cookiesOf(r);
}

describe('sin sesión', () => {
  it('las rutas públicas responden; las demás dan 401 no_session', async () => {
    const a = await user(c, 'ana');
    const s = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id);
    for (const u of ['/feed', '/fonts', '/me', '/users/ana', '/users/ana/posts', '/users/ana/replies', '/users/ana/likes', '/users/ana/styles', `/posts/${p.id}`, `/posts/${p.id}/replies`, `/styles/${s.id}`, '/auth/methods'])
      expect([u, (await as(c).get(u)).status]).toEqual([u, 200]);
    const h = as(c);
    for (const r of [
      await h.get('/feed/following'), await h.get('/me/styles'), await h.get('/me/fonts'), await h.patch('/me', { bio: 'x' }), await h.post('/posts', {}),
      await h.put(`/posts/${p.id}/like`), await h.del(`/posts/${p.id}`), await h.put('/users/ana/follow'), await h.put(`/me/styles/${s.id}`), await h.post('/files', {}),
      await h.post('/users', { username: 'beto' }), await h.get('/users/available?username=beto'),
    ]) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('no_session');
    }
  });

  it('GET /feed responde con la feed sin cuenta, sin respuestas ni borrados, con paginación', async () => {
    const a = await user(c, 'ana');
    const v = (await newStyle(c, a)).versions[0].id;
    const p1 = await newPost(c, a, v);
    const p2 = await newPost(c, a, v);
    const gone = await newPost(c, a, v);
    await newPost(c, a, v, { replyToId: p1.id });
    await as(c, a).del(`/posts/${gone.id}`);
    const r1 = (await as(c).get('/feed?limit=1')).body;
    expect(r1.items.map((p: any) => p.id)).toEqual([p2.id]);
    expect(Object.keys(r1.versions)).toEqual([p2.styleVersion]);
    const r2 = (await as(c).get(`/feed?limit=1&cursor=${r1.next}`)).body;
    expect(r2.items.map((p: any) => p.id)).toEqual([p1.id]);
    expect(r2.next).toBeNull();
    // con sesión, la de ese usuario (acá vacía: todos los posts son suyos)
    expect((await as(c, a).get('/feed')).body.items).toEqual([]);
  });

  it('una cookie inventada o el encabezado X-User-Id no identifican a nadie', async () => {
    const a = await user(c, 'ana');
    expect((await withCookie(c, 'soulnet.session_token=inventado.firma; __Secure-soulnet.session_token=x.y').get('/me')).body.user).toBeNull();
    expect((await as(c).get('/me/styles').set('X-User-Id', a)).status).toBe(401);
  });
});

describe('código por email', () => {
  it('entrar y crear la cuenta son el mismo camino; la sesión va solo en la cookie', async () => {
    const r0 = await send('Ana.Perez@Ejemplo.com');
    expect(r0.body).toEqual({ success: true });
    expect(codes).toEqual([{ email: 'ana.perez@ejemplo.com', code: expect.stringMatching(/^\d{6}$/) }]);
    const r = await enter('ana.perez@ejemplo.com', codes[0].code);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    const set = ([] as string[]).concat(r.headers['set-cookie']).find((x) => x.includes('session_token'))!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Secure/); // la API de los tests no está en localhost
    expect(set).toContain(`Max-Age=${60 * 86400}`);
    const acc = await c.db.account.findUniqueOrThrow({ where: { email: 'ana.perez@ejemplo.com' } });
    expect(acc.emailVerified).toBe(true);
    // el código ya se usó, y de vuelta es la misma cuenta
    expect((await enter('ana.perez@ejemplo.com', codes[0].code)).status).toBe(400);
    await pass(61);
    await byEmail('ana.perez@ejemplo.com');
    expect(await c.db.account.count()).toBe(1);
    expect(await c.db.session.count()).toBe(2); // una por dispositivo
  });

  it('no se guarda el código tal cual', async () => {
    await send('ana@ejemplo.com');
    expect((await c.db.verification.findFirstOrThrow()).value).not.toContain(codes[0].code);
  });

  it('un código incorrecto dice cuántos intentos quedan; al sexto intento no entra ni con el correcto', async () => {
    await send('ana@ejemplo.com');
    const { code } = codes[0];
    for (let left = 4; left >= 0; left--) {
      const r = await enter('ana@ejemplo.com', other(code));
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: 'INVALID_OTP', attemptsLeft: left });
    }
    const r = await enter('ana@ejemplo.com', code);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('TOO_MANY_ATTEMPTS');
    expect(await c.db.session.count()).toBe(0);
    expect((await enter('ana@ejemplo.com', code)).status).toBe(400);
  });

  it('vence a los 10 minutos', async () => {
    await send('ana@ejemplo.com');
    await pass(601);
    for (let i = 0; i < 2; i++) {
      const r = await enter('ana@ejemplo.com', codes[0].code);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('OTP_EXPIRED');
    }
  });

  it('pedir uno nuevo invalida el anterior; uno rechazado por el límite, no', async () => {
    await send('ana@ejemplo.com');
    expect((await send('ana@ejemplo.com')).status).toBe(429);
    await pass(61);
    await send('ana@ejemplo.com');
    expect(codes).toHaveLength(2);
    if (codes[0].code !== codes[1].code) expect((await enter('ana@ejemplo.com', codes[0].code)).status).toBe(400);
    expect((await send('ana@ejemplo.com')).status).toBe(429);
    expect((await enter('ana@ejemplo.com', codes[1].code)).status).toBe(200);
  });

  it('como mucho 1 envío por minuto y 5 por hora para cada email, también pidiendo desde varias IP o a la vez', async () => {
    const all = await Promise.all(Array.from({ length: 4 }, () => send('ana@ejemplo.com', newIp())));
    expect(all.map((r) => r.status).sort()).toEqual([200, 429, 429, 429]);
    const no = all.find((r) => r.status === 429)!;
    expect(no.body).toMatchObject({ code: 'TOO_MANY_CODES' });
    expect(no.body.retryAfter).toBeGreaterThan(50);
    expect(no.body.retryAfter).toBeLessThanOrEqual(60);
    for (let i = 1; i < CODE_LIMITS.emailPerHour; i++) {
      await pass(61);
      expect((await send('ana@ejemplo.com')).status).toBe(200);
    }
    await pass(61);
    const r = await send('ana@ejemplo.com');
    expect(r.status).toBe(429);
    expect(r.body.retryAfter).toBeGreaterThan(60);
    expect(codes).toHaveLength(5);
    // otro email sí puede
    expect((await send('beto@ejemplo.com')).status).toBe(200);
    await pass(3600);
    expect((await send('ana@ejemplo.com')).status).toBe(200);
  });

  it('como mucho 20 por hora para cada IP, que no se puede inventar', async () => {
    for (let i = 0; i < CODE_LIMITS.ipPerHour; i++) expect((await send(`a${i}@ejemplo.com`)).status).toBe(200);
    expect((await send('otro@ejemplo.com')).body.code).toBe('TOO_MANY_CODES');
    // el encabezado interno y las IP de más que mande el cliente no cuentan (hay un solo proxy de confianza)
    expect((await send('otro@ejemplo.com', `1.2.3.4, ${ip}`).set('X-Soulnet-Ip', '1.2.3.4')).status).toBe(429);
    expect((await send('otro@ejemplo.com', newIp())).status).toBe(200);
  });

  it('"Enviar código" responde igual con y sin cuenta', async () => {
    await user(c, 'ana');
    const a = await send('ana@soulnet.test');
    const b = await send('nadie@soulnet.test');
    expect([a.status, a.body]).toEqual([b.status, b.body]);
    expect(codes).toHaveLength(2);
  });

  it('si el email no sale, avisa y se puede volver a pedir', async () => {
    vi.mocked(c.app.get(MailService).sendCode).mockRejectedValueOnce(new Error('sin SMTP'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await send('ana@ejemplo.com')).body.code).toBe('MAIL_FAILED');
    quiet.mockRestore();
    expect((await send('ana@ejemplo.com')).status).toBe(200);
  });

  it('un email mal escrito da 400', async () => {
    expect((await send('ana')).status).toBe(400);
    expect(codes).toHaveLength(0);
  });
});

describe('rutas de Better Auth', () => {
  it('solo responden las que usa la aplicación (sin contraseñas)', async () => {
    const a = await user(c, 'ana');
    const h = as(c, a);
    for (const [i, r] of [
      await h.post('/auth/sign-up/email', { email: 'x@x.com', password: 'contraseña123', name: 'x' }),
      await h.post('/auth/sign-in/email', { email: 'ana@soulnet.test', password: 'contraseña123' }),
      await h.post('/auth/email-otp/request-password-reset', { email: 'ana@soulnet.test' }),
      await h.post('/auth/email-otp/send-verification-otp', { email: 'ana@soulnet.test', type: 'forget-password' }),
      await h.post('/auth/update-user', { name: 'x' }),
      await h.post('/auth/delete-user', {}),
      await h.get('/auth/get-session'),
      await h.get('/auth/list-sessions'),
    ].entries()) expect([i, r.status]).toEqual([i, 404]);
    expect(codes).toHaveLength(0);
  });

  it('no acepta pedidos de otro origen con la cookie (CSRF), y CORS solo da credenciales a la aplicación', async () => {
    const cookie = await (user(c, 'ana').then(() => devLogin(c, 'ana')));
    expect((await withCookie(c, cookie).post('/auth/sign-out').set('Origin', 'http://malo.test')).status).toBe(403);
    expect((await withCookie(c, cookie).get('/me')).body.user.username).toBe('ana');
    const ok = await withCookie(c, cookie).get('/me');
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect((await withCookie(c, cookie).get('/me').set('Origin', 'http://malo.test')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('GET /auth/methods dice qué métodos están configurados', async () => {
    expect((await as(c).get('/auth/methods')).body).toEqual(['email']);
  });
});

describe('GET /me y el perfil de la cuenta', () => {
  it('sin sesión, con una cuenta sin perfil y con perfil', async () => {
    expect((await as(c).get('/me')).body).toEqual({ user: null, needsProfile: false, suggested: null });
    const cookie = await byEmail('ana.perez@ejemplo.com');
    const h = withCookie(c, cookie);
    expect((await h.get('/me')).body).toEqual({ user: null, needsProfile: true, suggested: { username: 'anaperez', displayName: '' } });
    const r = await h.post('/users', { username: 'Ana_P', displayName: '  ' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ username: 'ana_p', displayName: 'ana_p', bio: [], avatar: null });
    expect(r.body.email).toBeUndefined();
    expect(await c.db.feed.findUnique({ where: { userId: r.body.id } })).not.toBeNull();
    const me = (await h.get('/me')).body;
    expect(me).toMatchObject({ user: { id: r.body.id, username: 'ana_p', email: 'ana.perez@ejemplo.com', followerCount: 0 }, needsProfile: false, suggested: null });
  });

  it('una cuenta sin perfil mira, pero lo demás da 401 no_profile', async () => {
    const h = withCookie(c, await byEmail('ana@ejemplo.com'));
    expect((await h.get('/feed')).status).toBe(200);
    for (const r of [await h.get('/feed/following'), await h.get('/me/styles'), await h.post('/posts', {}), await h.patch('/me', { bio: 'x' })]) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('no_profile');
    }
  });

  it('la sugerencia evita los nombres tomados, reservados y demasiado cortos', async () => {
    await user(c, 'ana');
    await user(c, 'ana2');
    const sug = async (email: string, name = '') => {
      const cookie = await byEmail(email);
      await c.db.account.update({ where: { email }, data: { name } });
      return (await withCookie(c, cookie).get('/me')).body.suggested;
    };
    expect((await sug('ana@ejemplo.com')).username).toBe('ana3');
    expect((await sug('admin@ejemplo.com')).username).toBe('admin2');
    expect((await sug('x@ejemplo.com')).username).toBe('usuario');
    expect(await sug('y@ejemplo.com', 'Íñigo Núñez-Ávila')).toEqual({ username: 'inigonunezavila', displayName: 'Íñigo Núñez-Ávila' });
    expect((await sug('z@ejemplo.com', 'x'.repeat(80))).username).toBe('x'.repeat(30));
  });

  it('POST /users: 409 si está tomado (también con otras mayúsculas) o si la cuenta ya tiene perfil; 400 si no cumple las reglas', async () => {
    await user(c, 'lucia');
    const h = withCookie(c, await byEmail('ana@ejemplo.com'));
    const tries: [string, number, string][] = [
      ['lucia', 409, 'taken'], ['LuCia', 409, 'taken'], ['soulnet', 400, 'reserved'], ['Admin', 400, 'reserved'], ['a b', 400, 'format'], ['ñandu', 400, 'format'],
      ['ana-p', 400, 'format'], ['ab', 400, 'length'], ['', 400, 'length'], ['a'.repeat(31), 400, 'length'],
    ];
    for (const [username, status, code] of tries) {
      const r = await h.post('/users', { username, displayName: 'x' });
      expect([username, r.status, r.body.code]).toEqual([username, status, code]);
      const av = await h.get(`/users/available?username=${encodeURIComponent(username)}`);
      expect(av.body).toEqual({ available: false, reason: code });
    }
    expect((await h.post('/users', { username: 'ana', displayName: 'x'.repeat(51) })).status).toBe(400);
    expect((await h.get('/users/available?username=Ana')).body).toEqual({ available: true, reason: null });
    // a la vez: se crea uno solo
    const rs = await Promise.all(['ana', 'ana_2'].map((username) => h.post('/users', { username })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    const again = await h.post('/users', { username: 'otra_mas' });
    expect([again.status, again.body.code]).toEqual([409, 'has_profile']);
  });

  it('el email no aparece en ninguna respuesta sobre usuarios, salvo GET /me', async () => {
    const a = await user(c, 'ana');
    const b = await user(c, 'beto');
    const s = await newStyle(c, a);
    const p = await newPost(c, a, s.versions[0].id);
    await newPost(c, b, s.versions[0].id, { replyToId: p.id });
    await as(c, b).put('/users/ana/follow');
    await as(c, b).put(`/posts/${p.id}/like`);
    const h = as(c, b);
    for (const u of ['/feed', '/feed/following', '/users/ana', '/users/beto', '/users/ana/posts', '/users/beto/replies', '/users/beto/likes', '/users/ana/styles', '/users/ana/followers', '/users/beto/following', `/posts/${p.id}`, `/posts/${p.id}/likes`, `/posts/${p.id}/replies`, `/styles/${s.id}`]) {
      const r = await h.get(u);
      expect([u, r.status]).toEqual([u, 200]);
      expect([u, r.text.includes('@soulnet.test'), r.text.includes('accountId')]).toEqual([u, false, false]);
    }
    expect((await h.patch('/me', { bio: [{ t: 'hola', s: 'base' }] })).text).not.toContain('@soulnet.test');
    expect((await h.get('/me')).body.user.email).toBe('beto@soulnet.test');
  });
});

describe('sesión', () => {
  it('se renueva con el uso, como mucho una vez por día, y la cookie también', async () => {
    await user(c, 'ana');
    await c.db.session.deleteMany();
    const cookie = await devLogin(c, 'ana');
    const left = async () => (await c.db.session.findFirstOrThrow()).expiresAt.getTime() - Date.now();
    const day = 86400e3;
    expect((await withCookie(c, cookie).get('/feed')).headers['set-cookie']).toBeUndefined();
    await c.db.$executeRaw`UPDATE "Session" SET "expiresAt" = "expiresAt" - interval '10 days'`;
    // una respuesta que se puede guardar en cachés compartidos nunca lleva la cookie
    expect((await withCookie(c, cookie).get('/versions/1')).headers['set-cookie']).toBeUndefined();
    const r = await withCookie(c, cookie).get('/feed');
    expect(cookiesOf(r)).toContain('session_token');
    expect(await left()).toBeGreaterThan(59.9 * day);
    expect((await withCookie(c, cookie).get('/feed')).headers['set-cookie']).toBeUndefined();
  });

  it('una sesión vencida es como no tener', async () => {
    const a = await user(c, 'ana');
    await c.db.$executeRaw`UPDATE "Session" SET "expiresAt" = now() - interval '1 minute'`;
    expect((await as(c, a).get('/feed')).status).toBe(200);
    expect((await as(c, a).get('/me')).body.user).toBeNull();
    expect((await as(c, a).get('/me/styles')).body.code).toBe('no_session');
  });

  it('"Cerrar sesión" cierra solo esta; "en todos los dispositivos", también las demás', async () => {
    await user(c, 'ana');
    const [one, two, three] = [await devLogin(c, 'ana'), await devLogin(c, 'ana'), await devLogin(c, 'ana')];
    const inside = async (x: string) => !!(await withCookie(c, x).get('/me')).body.user;
    expect((await withCookie(c, one).post('/auth/sign-out')).status).toBe(200);
    expect([await inside(one), await inside(two), await inside(three)]).toEqual([false, true, true]);
    const r = await withCookie(c, two).post('/auth/revoke-sessions');
    expect(r.status).toBe(200);
    expect([await inside(two), await inside(three)]).toEqual([false, false]);
    expect(await c.db.session.count()).toBe(0);
  });
});

describe('dev-login', () => {
  it('abre una sesión para un usuario que existe', async () => {
    await user(c, 'ana');
    expect((await withCookie(c, await devLogin(c, 'ana')).get('/me')).body.user.username).toBe('ana');
    expect((await as(c).post('/auth/dev-login', { username: 'nadie' })).status).toBe(404);
  });

  it('no existe con NODE_ENV=production', async () => {
    await user(c, 'ana');
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let x: Ctx | undefined;
    try {
      x = await makeApp();
      const r = await as(x).post('/auth/dev-login', { username: 'ana' });
      expect(r.status).toBe(404);
      expect(r.headers['set-cookie']).toBeUndefined();
      expect((await as(x).get('/auth/methods')).status).toBe(200);
    } finally {
      process.env.NODE_ENV = before;
      await x?.app.close();
    }
  });
});

describe('Google y Apple', () => {
  let g: Ctx;
  // lo que Google dice de quien entra
  let profile: Record<string, unknown> = {};
  beforeAll(async () => {
    const env = { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', APPLE_CLIENT_ID: 'aid', APPLE_CLIENT_SECRET: 'asecret' };
    Object.assign(process.env, env);
    g = await makeApp();
    for (const k of Object.keys(env)) process.env[k] = '';
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (!String(url instanceof Request ? url.url : url).startsWith('https://oauth2.googleapis.com/token')) return real(url, init);
      const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, token_type: 'Bearer', id_token: `${part({ alg: 'RS256' })}.${part(profile)}.x` });
    });
  });
  afterAll(async () => { vi.mocked(globalThis.fetch).mockRestore(); await g.app.close(); });

  // Va a Google y vuelve con un código (o con un error), como el navegador.
  async function google(p: Record<string, unknown>, back = 'code=abc') {
    profile = { sub: 'g1', name: 'Ana Pérez', picture: 'https://g.test/foto.jpg', email_verified: true, ...p };
    const go = await withCookie(g, undefined, ip).post('/auth/sign-in/social', { provider: 'google', callbackURL: `${ORIGIN}/`, errorCallbackURL: `${ORIGIN}/` });
    expect(go.status).toBe(200);
    const url = new URL(go.body.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe('http://api.test/auth/callback/google');
    return withCookie(g, cookiesOf(go), ip).get(`/auth/callback/google?${back}&state=${url.searchParams.get('state')}`);
  }

  it('entrar con Google crea la cuenta, sin guardar sus tokens, y vuelve a la aplicación', async () => {
    expect((await as(g).get('/auth/methods')).body).toEqual(['google', 'apple', 'email']);
    const r = await google({ email: 'ana@gmail.com' });
    expect([r.status, r.headers.location]).toEqual([302, `${ORIGIN}/`]);
    const me = (await withCookie(g, cookiesOf(r)).get('/me')).body;
    expect(me).toMatchObject({ user: null, needsProfile: true, suggested: { username: 'anaperez', displayName: 'Ana Pérez' } });
    const acc = await g.db.account.findUniqueOrThrow({ where: { email: 'ana@gmail.com' }, include: { providers: true } });
    expect(acc.emailVerified).toBe(true);
    expect(acc.providers).toHaveLength(1);
    expect(acc.providers[0]).toMatchObject({ providerId: 'google', idInProvider: 'g1', accessToken: null, refreshToken: null, idToken: null });
    // de vuelta, la misma cuenta
    await google({ email: 'ana@gmail.com' });
    expect([await g.db.account.count(), await g.db.accountProvider.count()]).toEqual([1, 1]);
    expect((await g.db.accountProvider.findFirstOrThrow()).accessToken).toBeNull();
  });

  it('Google y un código al mismo email son la misma cuenta, en cualquier orden', async () => {
    await byEmail('ana@gmail.com');
    await google({ email: 'ana@gmail.com' });
    await google({ email: 'beto@gmail.com', sub: 'g2' });
    await byEmail('beto@gmail.com');
    expect((await g.db.account.findMany({ include: { providers: true }, orderBy: { email: 'asc' } })).map((a) => [a.email, a.providers.length])).toEqual([['ana@gmail.com', 1], ['beto@gmail.com', 1]]);
  });

  it('no se vincula sola si el proveedor no da el email como verificado', async () => {
    await byEmail('ana@gmail.com');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await google({ email: 'ana@gmail.com', email_verified: false });
    quiet.mockRestore();
    expect(r.headers.location).toMatch(new RegExp(`^${ORIGIN}/\\?error=`));
    expect(cookiesOf(r)).not.toMatch(/session_token=[^;]/);
    expect(await g.db.accountProvider.count()).toBe(0);
  });

  it('si se cancela en el proveedor, vuelve a la aplicación con un error y sin sesión', async () => {
    const r = await google({ email: 'ana@gmail.com' }, 'error=access_denied');
    expect(r.headers.location).toBe(`${ORIGIN}/?error=access_denied`);
    expect(await g.db.session.count()).toBe(0);
  });

  it('no vuelve a una dirección que no es la de la aplicación', async () => {
    const r = await withCookie(g, undefined, ip).post('/auth/sign-in/social', { provider: 'google', callbackURL: 'http://malo.test/' });
    expect(r.status).toBe(403);
  });

  it('acepta la vuelta de Apple, que llega por POST desde su sitio', async () => {
    const r = await withCookie(g, undefined, ip).post('/auth/callback/apple').type('form').set('Origin', 'https://appleid.apple.com').set('Sec-Fetch-Site', 'cross-site').send('code=abc&state=xyz');
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('http://api.test/auth/callback/apple?code=abc&state=xyz');
  });
});
