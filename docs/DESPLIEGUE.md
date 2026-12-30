# KIIN · Guía de despliegue

Pasos para publicar la web con Supabase y Vercel. Nada de esto se ha ejecutado: requiere tus cuentas, tus claves y tus decisiones. Los límites y condiciones de los planes gratuitos cambian; confírmalos en las páginas oficiales antes de depender de ellos.

## 1. Supabase

1. Crea un proyecto (región cercana a México).
2. En **SQL Editor** ejecuta una sola vez, en orden: `supabase/01_schema.sql`, `02_policies.sql`, `03_storage.sql`, `04_seed.sql`, `05_team.sql`, `06_reviews.sql`, `07_readers.sql`.
3. **Authentication → Providers → Email**: activo, con **Confirm email** activado.
4. **Authentication → Sign In / Providers**: deja habilitado el registro de nuevos usuarios (los lectores crean su cuenta). El acceso a `/admin` no depende de eso: solo entra quien esté en la tabla `admins` (máximo 3) y, si activó TOTP, con su segundo factor.
5. **Authentication → Email Templates**: en **Confirm signup** y **Magic Link** incluye el código con `{{ .Token }}` (por ejemplo: «Tu código de KIIN es {{ .Token }}»). La web pide ese código de 6 dígitos para activar cuenta y para recuperar la contraseña. Sin esto los lectores no recibirán el PIN.
6. **Correo**: la app envía la confirmación y la recuperación con **Resend** (no con el correo de Supabase). Verifica `kiinmagazine.com` en Resend, crea una API key con permiso solo de envío y configúrala como `RESEND_API_KEY` en `.env.local` y en Vercel. Remitente: `KIIN <contacto@kiinmagazine.com>`.
7. **Authentication → URL Configuration**: Site URL = la URL pública definitiva; añade la misma a Redirect URLs.
8. **Project Settings → API**: copia la URL, la clave `anon` y la clave `service_role`. La `service_role` es secreta: solo en el servidor.

## 2. Primer administrador

Desde `PaginaWEB`, en PowerShell (la clave de servicio solo vive en ese proceso; no la guardes en `.env.local`):

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL='https://TU-PROYECTO.supabase.co'
$env:SUPABASE_SERVICE_ROLE_KEY='...'
node scripts/bootstrap-admin.mjs ras3ec@gmail.com "Tu nombre"
```

El script imprime una contraseña temporal aleatoria **una sola vez**. Al entrar en `/admin/login` el sistema te obliga a cambiarla. Después, desde **Equipo**, agrega a los otros dos administradores: la app genera su contraseña temporal y la muestra una vez. En **Cuenta** cada administrador debe activar la verificación en dos pasos (TOTP).

## 3. Vercel

1. Importa `kiinMagazine/KIIN-web` (la raíz del repositorio ya es la app): deja **Root Directory vacío**.
2. Variables de entorno:

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | URL HTTPS pública, sin barra final |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave `anon` |
| `SUPABASE_SERVICE_ROLE_KEY` | clave `service_role` (nunca `NEXT_PUBLIC_*`) |
| `CRON_SECRET` | cadena aleatoria larga |

3. Vercel Hobby se describe como **no comercial**. Antes de publicar confirma que KIIN cumple esa condición; con patrocinios, ventas o publicidad habrá que cambiar de plan o de proveedor.
4. El cron de `vercel.json` (keepalive) corre una vez al día. Los avisos de Instagram se generan cuando un administrador abre el panel; para que salgan a la hora exacta con el panel cerrado hace falta un programador (siguiente etapa, con la integración de Meta).

## 4. Contenido e imágenes

- Logos: coloca los archivos en `public/brand/` y escribe sus rutas en `brandAssets` de `src/config/site.ts` (logo, isotipo, isologo y `loaderVideo`).
- Portadas: súbelas desde **Biblioteca** en el panel (Storage de Supabase). Las de `public/covers/` son solo para desarrollo local.
- Sustituye el contenido demo por piezas propias con derechos y créditos.

## 5. Comprobación tras desplegar

- [ ] `/admin/login` con la contraseña temporal fuerza el cambio y luego entra.
- [ ] Un segundo navegador con la misma cuenta cierra la sesión anterior (sesión única).
- [ ] Crear una publicación, programarla en **Parrilla** y verla en la portada a la hora indicada.
- [ ] Crear una reseña, votar con los 3 administradores, publicar y ver las estrellas.
- [ ] Registrar un lector: llega el código, activa la cuenta, guarda una publicación y la ve en **Cuenta**.
- [ ] Recuperar contraseña con el código por correo.
- [ ] La sesión se cierra tras un periodo de inactividad (30 min en el panel, 60 min lectores) y no mientras hay actividad.
- [ ] `/rss.xml` y `/sitemap.xml` responden con la URL real; `/admin` y `/cuenta` no se indexan.
- [ ] `npm run backup` genera el respaldo; planifica una restauración de prueba.
- [ ] Revisión legal de privacidad, términos, cookies y derechos; medir LCP móvil y hacer una auditoría de accesibilidad.

## 6. Pulido visual (rama `feature/pulido-visual`, 2026-12-29)
Nada de esto se ha ejecutado. Hacerlo en este orden y solo con aprobación del dueño.

1. **Migración 14 en producción** (Supabase → SQL Editor del proyecto de producción): pegar `supabase/14_pulido.sql` completo y ejecutarlo una vez. Comprobar después:
   - `select count(*) from information_schema.columns where table_name='artists' and column_name='name_latin';` → 1
   - `select count(*) from pg_proc where proname='mundo_report_country';` → 1
   - Como visitante, `/mundo` sigue recomendando (la 14 solo agrega una columna y una función; `mundo_card` y `mundo_my_map` siguen devolviendo lo mismo más `name_latin`).
2. **Código**: commit en `feature/pulido-visual` → push de la rama → revisar la vista previa de Vercel (barra en los tres temas, `/mundo`, panel y una publicación) → merge a `main`. La vista previa lee la base de producción: con la 14 ya aplicada no hay errores; sin ella, `/mundo` funcionaría pero el reporte de país fallaría.
3. **Catálogo** (opcional, para los nombres latinos en producción): en local, `npm run mundo:latinos` (ya corrido) y luego `npm run mundo:publicar -- --produccion=<proyecto>`. El script se niega si la 14 no está aplicada.
4. **Comprobación tras desplegar**: barra fija y del color de cada tema; menú de móvil; `/mundo` sin país marcado al entrar, marco que no cambia al abrir el reproductor, nombre latino con el original debajo (p. ej. un artista de Japón); reportar un país y verlo en Notificaciones; reproductor en una publicación con Spotify; ver/ocultar contraseña en `/cuenta/entrar`; editor del panel (barra fija, guardar borrador, programar).

**Cómo regresar a la versión anterior**
- Código: en Vercel, *Promote to Production* del despliegue anterior (`d0c117e`), o `git revert` del merge en `main`.
- Base: ejecutar `supabase/14_pulido_down.sql` en el SQL Editor. Borra los reportes de país y la columna `name_latin`, y restaura `mundo_card` y `mundo_my_map` como estaban en la 13. La versión anterior del código funciona con o sin la 14, así que se puede revertir el código primero y la base después (o dejarla).
