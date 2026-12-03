// El @usuario (docs/cuentas.md, "Elegir el @usuario"): de 3 a 30 caracteres, solo letras sin acentos, números y "_".
// Se guarda en minúsculas y es único. Hay nombres reservados (rutas de la aplicación y de la API, y los que podrían
// hacerse pasar por Soulnet).
import { PrismaService } from './prisma.service.js';

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;

export const RESERVED = new Set([
  'soulnet', 'admin', 'api', 'auth', 'me', 'u', 'post', 'posts', 'estilos', 'nuevo', 'ayuda', 'soporte', 'entrar', 'ajustes',
  'available', // GET /users/available
]);

export type UsernameReason = 'taken' | 'reserved' | 'format' | 'length';

// Por qué un nombre no cumple las reglas (null: las cumple). No mira si está tomado.
export function usernameProblem(name: string): Exclude<UsernameReason, 'taken'> | null {
  if (!/^[a-z0-9_]*$/.test(name)) return 'format';
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) return 'length';
  if (RESERVED.has(name)) return 'reserved';
  return null;
}

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, USERNAME_MAX);

// Una sugerencia libre, armada con el nombre que da el proveedor o con la parte del email antes de la "@". Si está
// tomada (o reservada), con un número al final.
export async function suggestUsername(db: PrismaService, name: string, email: string) {
  const base = [slug(name), slug(email.split('@')[0])].find((s) => s.length >= USERNAME_MIN) ?? 'usuario';
  const withNumber = (n: number) => base.slice(0, USERNAME_MAX - String(n).length) + n;
  const random = () => withNumber(1000 + Math.floor(Math.random() * 1e6));
  const options = [base, ...Array.from({ length: 30 }, (_, i) => withNumber(i + 2)), random(), random(), random()].filter((s) => !usernameProblem(s));
  const taken = new Set((await db.user.findMany({ where: { username: { in: options } }, select: { username: true } })).map((u) => u.username));
  return options.find((s) => !taken.has(s)) ?? random();
}
