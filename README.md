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
- **App instalable:** la página trae manifest, íconos y service worker. En Android/Chrome aparece el botón **📲 Instalar**; en iPhone/iPad:
  Safari → Compartir → *Añadir a pantalla de inicio*. Se abre a pantalla completa, sin barra del navegador. Requiere **HTTPS** (o `localhost`);
  por `http://IP-de-la-red` el navegador solo crea un marcador. Los íconos se regeneran con `node scripts/make-icons.js`.

## Modos de funcionamiento

| Modo | Dónde guarda los datos | Cómo se usa |
|---|---|---|
| **Producción** (por defecto) | `data/` | `node server.js` o `iniciar.bat` |
| **Prueba (servidor local)** | `data-prueba/`, sembrado desde `datos-prueba.json` | `iniciar-prueba.bat` o `AGENDA_MODO=prueba node server.js` |
| **Prueba (GitHub Pages)** | En el navegador (localStorage), sembrado desde `datos-prueba.json` | Página publicada desde `docs/` |

El modo se define en `config.json` (`"modo": "produccion"` o `"prueba"`) y puede forzarse con la variable `AGENDA_MODO`.
Los datos de prueba nunca tocan `data/`. Las carpetas `data/` y `data-prueba/` **no se suben a git**.

### Ver la misma data en varios dispositivos
- **GitHub Pages:** todos los dispositivos cargan los mismos datos de `datos-prueba.json`. Lo que cada uno cambie queda **solo en ese navegador**
  (no se comparte). Para que todos vuelvan a la data original, cambia `"version"` en `datos-prueba.json`, ejecuta `node scripts/build-pages.js`,
  haz commit y push: cada dispositivo descarta lo suyo y recarga los datos del archivo.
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

## Checklist antes del pase a producción
- [ ] Probar cada perfil (admin, editor, lector) y confirmar qué ve y qué puede hacer.
- [ ] Crear, editar y eliminar eventos; adjuntar PDF e imagen y abrirlos.
- [ ] Revisar que Hoy / Mañana y el calendario (incluida la semana del mes siguiente a fin de mes) sean correctos.
- [ ] Crear usuarios, cambiar perfiles y contraseñas; confirmar que la bitácora lo registra.
- [ ] Revisar la bitácora: accesos fallidos, accesos denegados y cambios de eventos.
- [ ] En producción: `"modo": "produccion"`, cambiar las contraseñas iniciales y usar HTTPS delante del servidor si se expone fuera de la red local.
- [ ] Respaldo periódico de la carpeta `data/`.
