# Soulnet — Cuentas e inicio de sesión

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Cuentas e inicio de sesión
> Esta sección **no es borrador**: se puede implementar. Las hojas y pantallas usan el estilo de la interfaz (vidrio oscuro translúcido, texto blanco, fuente Inter, objetivos táctiles de 44 px como mínimo).

**Mirar no pide cuenta; participar, sí.** La aplicación siempre abre en Inicio ("Para vos"), haya sesión o no, sin pantalla de bienvenida ni pedido de entrar. La cuenta se pide recién cuando el usuario quiere hacer algo que la necesita.

### Sin cuenta
- **Al abrir:** el cliente pide la feed enseguida, sin esperar a saber si hay sesión, y en paralelo pide `GET /me`. Si la cookie trae una sesión válida, el servidor responde con la feed de ese usuario; si no, con la feed sin cuenta. No hay que tocar nada para "volver a entrar": la sesión guardada se usa sola.
- **Se puede, sin cuenta:** recorrer "Para vos", abrir las respuestas de un post, ver perfiles (con sus pestañas Posts, Respuestas, Estilos y Me gusta), abrir la hoja de Estilo y sus versiones, deslizar galerías y ver videos (también con sonido), "Ver más", abrir citas, Compartir y Buscar (salvo los filtros que dependen de quién mira: ver "Sin cuenta" en "Búsqueda").
- **Pide cuenta:** Me gusta, Responder, Citar, publicar ("+"), Guardar un estilo, Seguir, la pestaña "Siguiendo", y Mis estilos y Perfil de la barra inferior.
- **Nada se esconde ni se ve desactivado:** los botones están en su lugar, con sus cantidades, igual que con cuenta. Tocar uno de los que piden cuenta abre la **hoja para entrar** (ver abajo) y no hace nada más.
- **Barra inferior:** la misma (Inicio, Buscar, Mis estilos, Perfil y "+"). En lugar del avatar, Perfil muestra un círculo vacío. Tocar Mis estilos, Perfil o "+" abre la hoja para entrar sin cambiar de sección.
- **Barra superior:** a la derecha, una pastilla **"Entrar"** que abre la hoja para entrar (sin una acción pendiente).
- **Feed sin cuenta:** "Para vos" sin cuenta es la misma para todos, ordenada por popularidad (ver "Para vos (sin cuenta)" en "Feed y recomendación"). Reemplaza a la provisoria, que mostraba los posts más recientes.
- Sin cuenta no se guarda nada en el dispositivo como si fuera del usuario (ni me gusta, ni estilos, ni borradores).

### Hoja para entrar
Es la única pantalla de inicio de sesión: una hoja que sube desde abajo sobre la pantalla donde estaba el usuario (con el rebote de siempre). Detrás sigue viéndose la feed (o lo que hubiera), atenuada. **Entrar y crear una cuenta son el mismo camino:** si no hay cuenta con ese email o ese proveedor, se crea.
- **Contenido, de arriba hacia abajo:**
  1. Título **"Entrá a Soulnet"** y una línea con el motivo, según qué la abrió: "Para dar me gusta, entrá o creá tu cuenta." (y lo mismo con "responder", "citar este post", "publicar", "guardar este estilo", "seguir a @usuario", "ver los posts de quienes seguís", "tener tus estilos", "tener tu perfil"). Desde la pastilla "Entrar": "Mirá todo lo que quieras. Para participar, entrá o creá tu cuenta."
  2. Tres botones a todo el ancho, uno debajo del otro: **"Continuar con Google"**, **"Continuar con Apple"** y **"Continuar con email"**. Un método que el servidor no tenga configurado no aparece (ver "Métodos disponibles").
  3. Una línea chica: "Si no tenés cuenta, se crea al continuar. Al continuar aceptás los Términos y la Política de privacidad." (los dos con enlace; sus textos están pendientes).
- **Cerrar:** arrastrándola hacia abajo, tocando afuera, con un "×" arriba a la derecha o con Atrás (de la aplicación o del sistema). No cambia nada: se vuelve a donde estaba.
- **Con email**, la hoja cambia de paso sin cerrarse (Atrás vuelve al paso anterior de la hoja):
  1. Un campo de email (teclado de email, `autocomplete="email"`) y **"Enviar código"**.
  2. "Te mandamos un código a ana@ejemplo.com. Vence en 10 minutos.", un campo de 6 dígitos (`inputmode="numeric"`, `autocomplete="one-time-code"`, así el teclado del celular lo ofrece solo) que se envía solo al completar los 6, **"Reenviar código"** (se habilita a los 60 s, con la cuenta regresiva a la vista) y **"Usar otro email"**.
  - Errores, debajo del campo: "El código no es correcto." (con los intentos que quedan), "El código venció. Pedí uno nuevo." y "Demasiados intentos. Pedí un código nuevo." Si se pidieron demasiados códigos: "Esperá un momento antes de pedir otro código."
- **Con Google o Apple:** la aplicación va a la página del proveedor (redirección completa, no una ventana emergente: funciona igual en celulares y si la aplicación está instalada) y vuelve. Antes de irse guarda en `sessionStorage` la ruta donde estaba y la acción pendiente, para retomarlas al volver. Si el usuario cancela o algo falla, vuelve a la misma pantalla con la hoja abierta y un aviso: "No se pudo entrar con Google. Probá de nuevo."
- Mientras se espera una respuesta del servidor, el botón tocado muestra que está cargando y los demás no responden.

### Elegir el @usuario (la primera vez)
Una cuenta nueva todavía no tiene perfil (`Usuario`). Después de entrar por primera vez aparece la pantalla **"Elegí tu nombre"**, que sube desde abajo como lo que se apila:
- **@usuario:** de 3 a 30 caracteres, solo letras sin acentos, números y `_`. Se guarda en minúsculas y es único. Viene prellenado con una sugerencia armada a partir del nombre que da el proveedor o de la parte del email antes de la "@" (sin acentos ni caracteres no permitidos, recortada y, si ya está tomada, con un número al final). Mientras se escribe (después de 300 ms sin escribir) se ve si está disponible: "Disponible", "Ya está en uso", "Solo letras sin acentos, números y _" o "Entre 3 y 30 caracteres". Hay nombres reservados que no se pueden usar (como mínimo: `soulnet`, `admin`, `api`, `auth`, `me`, `u`, `post`, `posts`, `estilos`, `nuevo`, `ayuda`, `soporte`, `entrar`, `ajustes`).
- **Nombre visible:** hasta 50 caracteres, prellenado con el nombre que da el proveedor (con email, vacío). Si se deja vacío, se usa el @usuario.
- **"Listo"** abajo, al alcance del pulgar; se activa cuando el @usuario está disponible.
- No se piden avatar ni bio (el avatar arranca con las iniciales). No se usa la foto del proveedor.
- **Si se cierra** (Atrás o "×"), la sesión queda abierta pero sin perfil: la aplicación se comporta como sin cuenta, y la próxima vez que se toque algo que pide cuenta se abre directamente esta pantalla (no la hoja para entrar).

### Después de entrar
- **Se retoma lo que se quería hacer.** Al entrar con una cuenta que ya tiene perfil, o al tocar "Listo" en "Elegí tu nombre", la hoja (o la pantalla) se cierra, se queda en la misma pantalla y se hace la acción que abrió la hoja: se da el me gusta, se abre Responder, Citar o Nuevo post, se guarda el estilo, se sigue a @usuario, o se va a "Siguiendo", Mis estilos o Perfil. Desde la pastilla "Entrar", solo se queda donde estaba. Si la acción ya no se puede hacer (por ejemplo, el post se borró), aparece el aviso de error de siempre.
- Un aviso breve desde arriba: "Entraste como @usuario."
- La feed se vuelve a pedir (ahora con la del usuario) sin mover lo que se está viendo: el post que está al centro sigue al centro.
- Nada de esto queda en el historial: la hoja para entrar y "Elegí tu nombre" se reemplazan por la pantalla a la que se llega (regla de "Atrás nunca vuelve a un formulario ya completado").

### Sesión
- **Una sesión por dispositivo**, que dura **60 días** y se renueva sola con el uso (como mucho una vez por día). Se puede tener sesión en varios dispositivos a la vez.
- **Si la sesión vence o se cierra en otro dispositivo,** la aplicación pasa a funcionar sin cuenta sin interrumpir lo que se está viendo; lo próximo que pida cuenta abre la hoja para entrar. Si se estaba escribiendo un post, lo escrito no se pierde: al volver a entrar se publica con la acción pendiente.
- **Cerrar sesión:** en el menú del Perfil propio, **"Cerrar sesión"** (sin confirmación) y **"Cerrar sesión en todos los dispositivos"** (con confirmación: "Se va a cerrar tu sesión en todos los dispositivos, también en este."). Después se vuelve a Inicio sin cuenta y se borra del dispositivo lo que era del usuario: el caché de versiones de estilo (memoria e IndexedDB, porque puede tener versiones privadas), lo que esperaba en IndexedDB para un post sin publicar y el Cache Storage del service worker.
- Se quita "Cambiar de usuario (desarrollo)" del Perfil.

### Implementación
- **Dentro del monolito.** La autenticación es un módulo más de `apps/api` (`AuthModule`), no un servicio aparte. Se descartó un proveedor externo (Auth0, Clerk y parecidos): todo el modelo de dominio apunta al `Usuario`, así que habría que sincronizar usuarios entre dos sistemas, sumaría otro servicio a desplegar y cobran por usuario activo.
- **Librería: Better Auth**, con su adaptador de Prisma y la integración de NestJS `@thallesp/nestjs-better-auth` (la mantiene la comunidad; funciona con NestJS sobre Express, que es lo que ya usa el servidor). Rutas de Better Auth bajo `/auth/*`. **Prisma se queda en la versión 7** mientras el adaptador de Prisma de Better Auth no soporte Prisma 8.
- **Métodos:** Google y Apple (proveedores sociales de Better Auth) y código de un solo uso por email (su plugin de código por email). **Sin contraseñas:** no se habilita email y contraseña.
- **Cuenta y Usuario van separados** (ver "Modelo de dominio"). Las tablas de Better Auth se renombran para no chocar con las del dominio: su `user` es `Account` (la **cuenta**: email, si está verificado, nombre e imagen que da el proveedor, fechas), su `account` es `AccountProvider` (el vínculo con Google o Apple), y quedan `Session` y `Verification` (los códigos por email). `User` (el perfil público) suma `accountId`, único, que apunta a su `Account`. Una cuenta tiene 0 o 1 usuario: 0 mientras no eligió su @usuario. **El email y los datos del proveedor nunca aparecen en las respuestas sobre usuarios**, salvo en `GET /me` para su dueño.
- **Vincular métodos:** si alguien entra con Google y después con un código al mismo email (o al revés), es la misma cuenta. Se vincula sola solo cuando el proveedor da el email como verificado (Google y Apple lo hacen; el código por email lo verifica). Si en Apple se elige "Ocultar mi email", Apple da una dirección de reenvío, que cuenta como otro email.
- **Cookie de sesión:** `httpOnly`, `Secure` (salvo en `localhost`) y `SameSite=Lax`. No hay tokens en `localStorage`. La aplicación y la API tienen que estar en el **mismo sitio** (el mismo dominio registrable, por ejemplo `soulnet.app` y `api.soulnet.app`), así la cookie es de primera parte (Safari bloquea las de terceros); en desarrollo ya lo están (`localhost:5173` y `localhost:3000`). El cliente manda todos los pedidos con `credentials: "include"` y CORS permite credenciales solo para el origen de la aplicación (`CORS_ORIGIN`).
- **Guard:** un guard global reemplaza a `DevAuthGuard` y al encabezado `X-User-Id` (que se quita del cliente y del servidor). Lee la sesión de la cookie y deja en el pedido la cuenta y su usuario. `@Me()` sigue dando el id del `Usuario`. Las rutas `@Public()` funcionan sin sesión (y, si hay sesión, identifican al usuario). Las demás responden **401** con `{ "code": "no_session" }` si no hay sesión, o `{ "code": "no_profile" }` si la cuenta todavía no eligió su @usuario. El cliente, ante esos 401, abre la hoja para entrar o "Elegí tu nombre", con la acción que falló como acción pendiente.
- **Rutas que cambian:**
  - `GET /feed` pasa a ser pública: sin sesión, devuelve la feed sin cuenta. `GET /feed/following` sigue pidiendo sesión.
  - `GET /me` pasa a ser pública y responde siempre 200: `{ user, needsProfile, suggested }`. Sin sesión, `user` es `null` y `needsProfile` es `false`; con una cuenta sin perfil, `user` es `null`, `needsProfile` es `true` y `suggested` trae `{ username, displayName }` para prellenar "Elegí tu nombre"; con perfil, `user` es el usuario (con su email).
  - `POST /users` deja de crear usuarios sueltos: crea el perfil de la cuenta de la sesión, con `{ username, displayName }`. Pide una sesión (con una cuenta sin perfil). Responde 409 si el @usuario está tomado (sin distinguir mayúsculas y minúsculas) o si la cuenta ya tiene perfil, y 400 si no cumple las reglas o es reservado.
  - Nueva `GET /users/available?username=…` (pide sesión): `{ available, reason }`, con `reason` entre `taken`, `reserved`, `format` y `length`.
  - Nueva `GET /auth/methods` (pública): qué métodos están configurados (`["google", "apple", "email"]`), para mostrar solo esos botones.
- **Seguridad:**
  - Códigos por email: 6 dígitos, vencen a los 10 minutos, 5 intentos como mucho; pedir uno nuevo invalida el anterior. Como mucho 1 envío por minuto y 5 por hora para cada email, y 20 por hora para cada IP.
  - "Enviar código" responde lo mismo exista o no una cuenta con ese email (no deja averiguar quién está registrado).
  - Límite de pedidos de Better Auth activado en todas sus rutas.
  - `trustedOrigins` de Better Auth = el origen de la aplicación. Junto con `SameSite=Lax` y CORS (todo lo que cambia algo va por POST, PUT o DELETE con JSON), eso cubre CSRF.
  - Los secretos (`BETTER_AUTH_SECRET`, las credenciales de Google y Apple y las del envío de emails) van en `.env`, nunca en el repo; `apps/api/.env.example` lista sus nombres.
- **Emails:** se mandan por SMTP (así cambiar de proveedor es cambiar la configuración). En desarrollo, **Mailpit** en `docker-compose.yml` (SMTP en el puerto 1025, bandeja web en `http://localhost:8025`), y además el servidor escribe el código en la consola. El email del código es texto simple: "Tu código para entrar a Soulnet es 123456. Vence en 10 minutos. Si no lo pediste, ignorá este mensaje."
- **Métodos disponibles:** si faltan en `.env` las credenciales de Google o de Apple, ese método no se configura y su botón no aparece. Así se puede desarrollar solo con email.
- **Desarrollo, seed y tests:**
  - El seed crea una cuenta para cada usuario de ejemplo (email `<usuario>@soulnet.test`, verificado).
  - Fuera de producción (`NODE_ENV` distinto de `production`) existe `POST /auth/dev-login` con `{ username }`, que abre una sesión para ese usuario. En producción **la ruta no se registra**. La hoja para entrar muestra, solo en desarrollo, una fila "Entrar como… (desarrollo)" con los usuarios del seed (reemplaza a la pantalla de entrada de desarrollo actual).
  - Los tests del servidor se identifican con la cookie que da `dev-login` (en lugar de `X-User-Id`).
- **Pendiente de decidir (no implementar hasta que esté definido acá):**
  - El proveedor de emails en producción.
  - Los textos de los Términos y de la Política de privacidad.
  - Eliminar la cuenta (Apple lo exige a las aplicaciones de iOS que permiten crear cuentas) y qué pasa con sus posts, estilos y versiones.
  - Cambiar el @usuario después de elegirlo, y editar el email.
  - Llaves de acceso (passkeys), como método más adelante.
  - Iniciar sesión con Apple necesita una cuenta de Apple Developer y una dirección con HTTPS para la vuelta: hasta tenerlas, Apple no se configura (su botón no aparece).
