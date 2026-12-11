# Mi Agenda

Agenda de eventos con archivos adjuntos (PDF / imagen), perfiles de usuario y bitácora de actividad.
Sin dependencias: solo necesita [Node.js](https://nodejs.org) 18 o superior.

- **Perfiles:** Administrador (todo + usuarios + bitácora), Editor (registra y edita eventos) y Solo lectura.
- **Módulos:** cada carpeta de `modules/` agrega una pestaña (ver [modules/README.md](modules/README.md)).
- **Bitácora:** registra accesos, consultas y cambios en `data/bitacora.jsonl` (solo se agrega, no se edita desde la app).

- **Bloqueo de IP:** el administrador bloquea IPs o rangos IPv4 (`203.0.113.0/24`) desde la pestaña *Bloqueo de IP* o con el botón 🚫 de la bitácora.
  Una IP bloqueada no puede abrir nada (ni la pantalla de acceso). No se puede bloquear la propia IP. La lista vive en `data/ips-bloqueadas.json`;
  si alguien se bloquea por error, se edita ese archivo y se reinicia el servidor.
  - **Detrás de un proxy** (Caddy, Nginx…) pon `"proxy": true` en `config.json` (o `AGENDA_PROXY=1`) para leer la IP real desde `X-Forwarded-For`.
    Sin proxy debe quedar en `false`, o cualquiera podría falsear su IP.

- **Calendario:** al tocar un día se abre una ventana con todo lo que hay ese día (hora, lugar, notas, adjuntos); los editores pueden agregar un evento desde ahí.
- **Cámara (celulares y tabletas):** el botón **📷 Tomar foto** abre la cámara y adjunta la foto al evento. El navegador pide el permiso de cámara la primera vez.
  Las fotos se reducen a 1600 px antes de subirlas.
- **Estado del evento:** un evento puede marcarse **cancelado** o **pospuesto** (botones en su ficha; los editores pueden reactivarlo). Queda como histórico: solo lectura (no se edita ni se le cambian adjuntos), sin alarmas ni notificaciones push, y se muestra tachado/etiquetado. Solo se puede reactivar o eliminar. Cada cambio de estado queda en la bitácora.
- **Visor de adjuntos:** las imágenes y los PDF se ven dentro de la app (sin abrir otra pestaña), con botón **‹ Volver**, la tecla Esc o el gesto/botón «atrás» del celular.
  Con varias imágenes se pasa con las flechas o deslizando; tocar la imagen la amplía. En iPhone/iPad los PDF se ofrecen con un botón «Abrir PDF» porque Safari no los muestra completos dentro de la página.
- **App instalable:** la página trae manifest, íconos y service worker. En Android/Chrome aparece el botón **📲 Instalar**; en iPhone/iPad:
  Safari → Compartir → *Añadir a pantalla de inicio*. Se abre a pantalla completa, sin barra del navegador. Requiere **HTTPS** (o `localhost`);
  por `http://IP-de-la-red` el navegador solo crea un marcador. Los íconos se regeneran con `node scripts/make-icons.js`.

- **Sesión de 48 h:** al entrar, el usuario sigue dentro en ese dispositivo 48 horas y el plazo se renueva mientras use la app. Las sesiones se guardan
  (solo la huella del token) en `data/sesiones.json` o en la base SQL, así que **sobreviven a reinicios del servidor**. `AGENDA_SESION_HORAS` cambia la duración.
- **Alarmas de eventos (botón ⏰ Alarmas):** cada usuario, sea cual sea su perfil, elige cuánto antes debe sonar (al comenzar, 5/10/15/30 min, 1/2 h, 1 día),
  el sonido (campana, bocina, reloj digital) y el volumen. Al llegar la hora suena y sale una ventana con *Entendido* / *Posponer 5 min*; si se permiten las
  notificaciones del sistema, también aparece una aunque la pestaña esté oculta. Se guarda por usuario (`/api/preferencias`), así que lo ve en todos sus dispositivos.
  - **Sonido:** suena **solo mientras la app esté abierta** en el dispositivo (puede estar en segundo plano). Si el equipo se bloquea o el navegador descarta la pestaña,
    no suena; los navegadores de celular son los más estrictos.
  - **Notificaciones push (con la app cerrada):** en ⏰ Alarmas → *Notificaciones push* → **Activar en este dispositivo** (pide el permiso del navegador). Desde entonces el
    **servidor** envía el aviso a ese dispositivo a la hora elegida, aunque la app esté cerrada o el equipo bloqueado, y al tocarla abre la app. Si la app está abierta y a la vista,
    no se duplica: avisa ella con sonido. Detalles:
    - Requiere **HTTPS** (o `localhost`) y no existe en la versión de GitHub Pages (no tiene servidor). En iPhone/iPad solo funciona con la app **instalada** (Compartir → *Añadir a pantalla de inicio*, iOS 16.4+).
    - Usa Web Push estándar sin dependencias (`core/push.js`): claves VAPID propias que se generan solas y quedan en el almacén (`config-push`), mensajes cifrados (RFC 8291), un aviso cada 30 s como máximo de retraso.
      Solo se envía a los servicios push de Google, Mozilla, Apple y Microsoft. `AGENDA_PUSH_CONTACTO` (por ejemplo `mailto:tu@correo.com`) define el contacto del token VAPID.
    - La hora del evento se interpreta en la **zona horaria del dispositivo** que se suscribió. Un usuario puede tener hasta 10 dispositivos.
    - El servidor debe estar encendido y con una sola instancia (los avisos pendientes se calculan en memoria).
  - El navegador solo deja sonar tras un toque en la página: si hace falta, aparece una franja amarilla *«Toca aquí para activar el sonido»*.
  - Los eventos sin hora no tienen alarma. Un aviso que se pasó mientras la app estaba cerrada no suena después de que el evento empieza.

## Modos de funcionamiento

| Modo | Dónde guarda los datos | Cómo se usa |
|---|---|---|
| **Producción** (por defecto) | `data/` | `node server.js` o `iniciar.bat` |
| **Prueba (servidor local)** | `data-prueba/`, sembrado desde `datos-prueba.json` | `iniciar-prueba.bat` o `AGENDA_MODO=prueba node server.js` |
| **Prueba (GitHub Pages)** | En el navegador (localStorage), sembrado desde `datos-prueba.json` | Página publicada desde `docs/` |

El modo se define en `config.json` (`"modo": "produccion"` o `"prueba"`) y puede forzarse con la variable `AGENDA_MODO`.
Los datos de prueba nunca tocan `data/`. Las carpetas `data/` y `data-prueba/` **no se suben a git**.

### Ver la misma data en varios dispositivos
- **GitHub Pages con base de datos en un `.json` de GitHub (compartida):** los datos viven en `agenda-db.json`, en la rama **`db`** del repositorio
  (se puede abrir y leer en github.com). Todos los dispositivos que abren la página ven lo mismo, sin hacer nada.
  - **Ver:** no necesita nada.
  - **Guardar cambios:** cada dispositivo pega **una vez** un token de GitHub en la franja amarilla (botón **Conectar**). Se crea en
    GitHub → Settings → Developer settings → *Fine-grained tokens*: solo este repositorio, permiso **Contents: Read and write**, con vencimiento corto.
    El token queda únicamente en ese dispositivo (localStorage); nunca se sube al repositorio.
  - Cada cambio es un commit en la rama `db` (no dispara la publicación de la página). Las consultas no se registran. Los adjuntos van como archivos
    en `archivos/` de esa misma rama (hasta 5 MB). Si dos dispositivos guardan a la vez, el segundo se reintenta sobre lo último.
  - **Crear o restablecer** esa rama con los datos de `datos-prueba.json`: `node scripts/publicar-db.js` (usa tu sesión de `gh`; `--dry` solo muestra el JSON),
    o el botón *Restablecer datos de prueba* de la franja (con token conectado).
  - ⚠️ El repositorio es público: las contraseñas de prueba quedan visibles en `agenda-db.json`. Usa solo contraseñas de prueba.
  - Si quitas `"github"` de `config.json`, la página vuelve a guardar los datos solo en el navegador de cada dispositivo.
- **Servidor en modo prueba (datos compartidos de verdad):** inicia `iniciar-prueba.bat`; la consola muestra la dirección de red
  (`http://192.168.x.x:3000`). Cualquier celular, tableta u otra PC de la misma red entra ahí y ve y modifica la misma data (`data-prueba/`).
  Cambiar `"version"` o ejecutar `node scripts/reset-prueba.js` la deja limpia otra vez.

### Datos de prueba
Se editan en [`datos-prueba.json`](datos-prueba.json): usuarios (`admin/admin`, `editor/editor`, `lector/lector`) y eventos.
En los eventos, `dia` es un desplazamiento respecto a hoy (0 = hoy, 1 = mañana), así que siempre hay eventos de hoy y de mañana.
Para volver a los datos originales: en GitHub Pages usa el botón **Restablecer datos de prueba**; en el servidor local borra la carpeta `data-prueba/`.

### Limitaciones de GitHub Pages
Pages solo sirve archivos estáticos, así que **no ejecuta `server.js`**. La versión publicada usa `public/mock-api.js`, que simula el servidor
en el navegador (cada visitante tiene sus propios datos, adjuntos de hasta 1.5 MB). Sirve para validar pantallas, flujos y permisos,
no la seguridad real ni el servidor. Si cambias reglas en los módulos del servidor (`modules/*/index.js`), replícalas en `public/mock-api.js`.

## Publicar / actualizar la página de pruebas
```
node scripts/build-pages.js   # regenera docs/
git add -A && git commit -m "Actualiza modo prueba" && git push
```
GitHub Pages publica la carpeta `/docs` de la rama `main`.

## SQL Server / Azure
Con la variable `AGENDA_SQL` (cadena de conexión de SQL Server o Azure SQL) la app guarda en la base en vez de en `data/`:
- Tablas que crea sola al arrancar: `dbo.registros` (usuarios, eventos y reglas de IP, una fila por registro), `dbo.bitacora` (una fila por acción) y `dbo.adjuntos` (PDF e imágenes).
- Los datos se leen una vez al arrancar y cada cambio se escribe a la base; por eso debe haber **una sola instancia** de la app (no escalar a varias).
- `AGENDA_ADMIN_CLAVE` define la contraseña del usuario `admin` cuando la base está vacía (si no, es `1234`). `AGENDA_PROXY=1` detrás de Azure.
- Despliegue en Azure (App Service Linux + Azure SQL): `.\scripts\desplegar-azure.ps1 -Nombre mi-agenda` (requiere `az login`). Para actualizar el código: agregar `-SoloCodigo`.
- Sin `AGENDA_SQL` la app sigue funcionando con archivos JSON, sin dependencias.

## Checklist antes del pase a producción
- [ ] Probar cada perfil (admin, editor, lector) y confirmar qué ve y qué puede hacer.
- [ ] Crear, editar y eliminar eventos; adjuntar PDF e imagen y abrirlos.
- [ ] Revisar que Hoy / Mañana y el calendario (incluida la semana del mes siguiente a fin de mes) sean correctos.
- [ ] Crear usuarios, cambiar perfiles y contraseñas; confirmar que la bitácora lo registra.
- [ ] Revisar la bitácora: accesos fallidos, accesos denegados y cambios de eventos.
- [ ] En producción: `"modo": "produccion"`, cambiar las contraseñas iniciales y usar HTTPS delante del servidor si se expone fuera de la red local.
- [ ] Respaldo periódico de la carpeta `data/`.
