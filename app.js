// Agenda — servidor núcleo. Sin dependencias: solo Node.js.
// Cada carpeta en /modules se carga sola (ver modules/README.md).
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const store = require('./core/store');
const auth = require('./core/auth');
const audit = require('./core/audit');
const config = require('./core/config');
const seed = require('./core/seed');
const ip = require('./core/ip');
const ipblock = require('./core/ipblock');
const push = require('./core/push');
const avisos = new Map(); // IP -> última vez que se anotó un acceso bloqueado

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0'; // accesible desde otros equipos de la red
const routes = [];

// ---- Router ---------------------------------------------------------
// roles: undefined = público, 'any' = cualquier perfil con sesión, 'editor' = solo editores
function route(method, pattern, roles, handler) {
  const keys = [];
  const rx = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, rx, keys, roles, handler });
}

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Archivo demasiado grande'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const ctx = {
  route, send, store, auth, audit, ip, ipblock,
  json: async req => {
    const b = await readBody(req, 1e6);
    try { return b.length ? JSON.parse(b) : {}; }
    catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
  },
  raw: (req, limit) => readBody(req, limit),
};

// ---- Módulos ---------------------------------------------------------
const modulos = [];
const MODDIR = path.join(__dirname, 'modules');
for (const dir of fs.readdirSync(MODDIR)) {
  const mf = path.join(MODDIR, dir, 'module.json');
  if (!fs.existsSync(mf)) continue;
  const meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
  meta.id = dir;
  if (fs.existsSync(path.join(MODDIR, dir, 'index.js'))) require(path.join(MODDIR, dir, 'index.js'))(ctx);
  modulos.push(meta);
  console.log('Módulo cargado:', meta.titulo);
}
modulos.sort((a, b) => (a.orden || 99) - (b.orden || 99));

// ---- Rutas del núcleo ---------------------------------------------
route('POST', '/api/login', undefined, async (req, res) => {
  const { usuario, clave } = await ctx.json(req);
  const r = auth.login(usuario, clave, ip.cliente(req));
  if (r.error) {
    audit.log({ usuario: String(usuario ?? '').slice(0, 40) }, req, 'Inicio de sesión fallido', r.error);
    return send(res, 401, { error: r.error });
  }
  audit.log(r.user, req, 'Inicio de sesión');
  const https = req.socket.encrypted || (config.proxy && req.headers['x-forwarded-proto'] === 'https'); // detrás de Azure: cookie solo por HTTPS
  send(res, 200, { user: r.user }, { 'Set-Cookie': `sid=${r.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${https ? '; Secure' : ''}` });
});

route('POST', '/api/logout', undefined, (req, res, { user }) => {
  if (user) audit.log(user, req, 'Cierre de sesión');
  auth.logout(req);
  send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
});

route('POST', '/api/clave', 'any', async (req, res, { user, log }) => {
  const b = await ctx.json(req);
  const r = auth.cambiarClave(user.id, b.actual, b.nueva, ip.cliente(req), req);
  if (r.error) { log('Cambio de contraseña fallido', r.error); return send(res, 400, { error: r.error }); }
  log('Cambió su contraseña');
  send(res, 200, { user: r.user });
});

// Alarmas de eventos: cada usuario elige cuánto antes quiere el aviso (minutos). Suenan en el navegador (public/alarmas.js).
const AVISOS_OK = [0, 5, 10, 15, 30, 60, 120, 1440]; // al momento, 5/10/15/30 min, 1 h, 2 h, 1 día
const SONIDOS = ['campana', 'bocina', 'digital'];
const alarmasDe = auth.alarmasDe;
route('GET', '/api/preferencias', 'any', (req, res, { user }) => send(res, 200, { alarmas: alarmasDe(auth.users.find(x => x.id === user.id)) }));
route('PUT', '/api/preferencias', 'any', async (req, res, { user, log }) => {
  const b = (await ctx.json(req)).alarmas ?? {};
  const avisos = [...new Set((Array.isArray(b.avisos) ? b.avisos : []).map(Number).filter(n => AVISOS_OK.includes(n)))].sort((x, y) => x - y);
  const a = { activa: !!b.activa, avisos, sonido: SONIDOS.includes(b.sonido) ? b.sonido : 'campana', volumen: Math.min(1, Math.max(0.1, Number(b.volumen) || 0.8)) };
  auth.users.find(x => x.id === user.id).alarmas = a;
  store.save('usuarios');
  log('Configuró sus alarmas', a.activa ? `avisos: ${avisos.join(', ') || 'ninguno'} min antes` : 'desactivadas');
  send(res, 200, { alarmas: a });
});

// Notificaciones push: avisan de los eventos aunque la app esté cerrada (core/push.js)
route('GET', '/api/push/clave', 'any', (req, res) => send(res, 200, { publica: push.clavePublica() }));
route('POST', '/api/push/suscribir', 'any', async (req, res, { user, log }) => {
  const b = await ctx.json(req);
  const r = push.suscribir(user.id, b.suscripcion, b.zona);
  if (r.error) return send(res, 400, { error: r.error });
  log('Activó notificaciones push', 'zona ' + String(b.zona || 'UTC').slice(0, 40));
  send(res, 201, { ok: true });
});
route('POST', '/api/push/baja', 'any', async (req, res, { user, log }) => {
  push.baja(user.id, (await ctx.json(req)).endpoint);
  log('Desactivó notificaciones push');
  send(res, 200, { ok: true });
});
route('POST', '/api/push/prueba', 'any', async (req, res, { user }) => send(res, 200, await push.prueba(user.id)));

route('GET', '/api/me', 'any', (req, res, { user }) =>
  send(res, 200, { user, modulos: modulos.filter(m => !m.roles || m.roles.includes(user.rol)) }));

// ---- Servidor ---------------------------------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8' };

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'No encontrado');
    send(res, 200, data, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const pathname = decodeURIComponent(url.pathname);
    const user = auth.fromRequest(req);

    // IPs bloqueadas: se rechazan todas las peticiones (páginas, API y archivos)
    const regla = ipblock.bloqueada(ip.cliente(req));
    if (regla) {
      const k = ip.cliente(req), ahora = Date.now();
      if (!avisos.has(k) || ahora - avisos.get(k) > 60000) { // un aviso por minuto por IP para no llenar la bitácora
        avisos.set(k, ahora);
        audit.log(user, req, 'Acceso bloqueado', `IP bloqueada por la regla ${regla.ip}`);
      }
      return send(res, 403, 'Acceso bloqueado');
    }

    if (pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'agenda') return send(res, 403, { error: 'Solicitud no válida' });
      // Con contraseña pendiente de cambio solo se permite cambiarla, ver quién es o salir
      if (user?.cambiarClave && !['/api/me', '/api/logout', '/api/clave'].includes(pathname))
        return send(res, 403, { error: 'Debes cambiar tu contraseña antes de continuar', cambiarClave: true });
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.rx.exec(pathname);
        if (!m) continue;
        if (r.roles && !user) return send(res, 401, { error: 'Inicia sesión' });
        const puede = r.roles === 'any' || r.roles === undefined || (r.roles === 'editor' && ['editor', 'admin'].includes(user.rol)) || (r.roles === 'admin' && user.rol === 'admin');
        if (!puede) {
          audit.log(user, req, 'Acceso denegado', req.method + ' ' + pathname);
          return send(res, 403, { error: 'No tienes permiso para hacer esto' });
        }
        const params = {}; r.keys.forEach((k, i) => params[k] = m[i + 1]);
        return await r.handler(req, res, { params, query: url.searchParams, user, log: (accion, detalle) => audit.log(user, req, accion, detalle) });
      }
      return send(res, 404, { error: 'No existe' });
    }

    // Configuración pública para el navegador (en modo prueba incluye las cuentas de ejemplo)
    if (pathname === '/config.json') return send(res, 200, { modo: config.modo, estatico: false, cuentas: seed.cuentas });

    // Código de frontend de los módulos (solo con sesión)
    const mm = /^\/modules\/([\w-]+)\/front\.js$/.exec(pathname);
    if (mm) {
      if (!user) return send(res, 401, 'Inicia sesión');
      return serveFile(res, path.join(MODDIR, mm[1], 'front.js'));
    }

    // Archivos estáticos
    const pub = path.join(__dirname, 'public');
    const file = path.join(pub, pathname === '/' ? 'index.html' : pathname);
    if (!file.startsWith(pub + path.sep)) return send(res, 403, 'Prohibido');
    serveFile(res, file);
  } catch (e) {
    send(res, e.status || 500, { error: e.status ? e.message : 'Error interno' });
    if (!e.status) console.error(e);
  }
}).listen(PORT, HOST, () => {
  console.log(`Agenda lista en http://localhost:${PORT} — modo ${config.modo.toUpperCase()}${config.modo === 'prueba' ? ' (datos en data-prueba/)' : ''}`);
  push.iniciar(); // revisa cada 30 s qué avisos de eventos tocan y los envía a los dispositivos suscritos
  // Direcciones para abrirla desde otros dispositivos de la misma red (celular, tableta, otra PC)
  const redes = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal);
  for (const i of redes) console.log(`  Desde otros dispositivos de tu red: http://${i.address}:${PORT}`);
});
