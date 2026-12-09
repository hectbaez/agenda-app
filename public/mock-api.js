// API simulada para el MODO PRUEBA ESTÁTICO (GitHub Pages): no hay servidor, así que
// todo se guarda en el navegador (localStorage) a partir de datos-prueba.json.
// Replica las reglas del servidor real (perfiles, permisos y bitácora). Solo para pruebas.
const KEY = 'agenda_prueba_v1', SES = 'agenda_prueba_sesion';
const PERFIL = { admin: 'Administrador', editor: 'Editor', lector: 'Solo lectura' };
const TIPOS = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_BYTES = 1.5 * 1024 * 1024; // localStorage es pequeño: en prueba los adjuntos se limitan
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
class Err extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export function crearMock(semilla, modulos) {
  let db;
  const guardar = () => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch { throw new Err(413, 'Se llenó el almacenamiento del navegador. Restablece los datos de prueba.'); }
  };
  function sembrar() {
    db = {
      usuarios: semilla.usuarios.map(u => ({ id: uid(), ...u })),
      eventos: semilla.eventos.map(({ dia, ...e }) => {
        const d = new Date(); d.setDate(d.getDate() + dia);
        return { id: uid(), hora: '', lugar: '', descripcion: '', ...e, fecha: ymd(d), archivos: [] };
      }),
      bitacora: [], archivos: {}, ips: [], version: semilla.version,
    };
    guardar();
  }
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
  // Si cambió la versión de datos-prueba.json, este dispositivo descarta lo guardado y vuelve a los datos del archivo
  if (!db || db.version !== semilla.version) sembrar();

  const pub = u => ({ id: u.id, nombre: u.nombre, usuario: u.usuario, rol: u.rol });
  const yo = () => db.usuarios.find(u => u.id === sessionStorage.getItem(SES));
  const log = (user, accion, detalle = '') => {
    db.bitacora.push({ t: new Date().toISOString(), usuario: user?.usuario || '-', nombre: user?.nombre || '', rol: user?.rol || '', ip: 'navegador', accion, detalle: String(detalle).slice(0, 500) });
    if (db.bitacora.length > 2000) db.bitacora.splice(0, db.bitacora.length - 2000);
    guardar();
  };
  const resumen = e => `"${e.titulo}" (${e.fecha}${e.hora ? ' ' + e.hora : ''})`;
  const txt = (v, max) => String(v ?? '').trim().slice(0, max);
  const admins = () => db.usuarios.filter(u => u.rol === 'admin').length;

  function limpiar(b) {
    const e = { titulo: txt(b.titulo, 200), fecha: txt(b.fecha, 10), hora: txt(b.hora, 5), lugar: txt(b.lugar, 200), descripcion: txt(b.descripcion, 5000) };
    if (!e.titulo) throw new Err(400, 'El título es obligatorio');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) throw new Err(400, 'La fecha no es válida');
    if (e.hora && !/^\d{2}:\d{2}$/.test(e.hora)) throw new Err(400, 'La hora no es válida');
    return e;
  }
  const evento = id => { const e = db.eventos.find(x => x.id === id); if (!e) throw new Err(404, 'Evento no encontrado'); return e; };

  // ---- Rutas (mismo contrato que el servidor real) ----
  const rutas = [];
  const R = (m, p, roles, fn) => rutas.push({ m, roles, fn, keys: [...p.matchAll(/:(\w+)/g)].map(x => x[1]), rx: new RegExp('^' + p.replace(/:(\w+)/g, '([^/]+)') + '$') });

  R('POST', '/api/login', undefined, ({ body }) => {
    const usuario = String(body.usuario ?? '').trim().toLowerCase();
    const u = db.usuarios.find(x => x.usuario === usuario);
    if (!u || u.clave !== String(body.clave ?? '')) {
      log({ usuario: usuario.slice(0, 40) }, 'Inicio de sesión fallido', 'Usuario o contraseña incorrectos');
      throw new Err(401, 'Usuario o contraseña incorrectos');
    }
    sessionStorage.setItem(SES, u.id);
    log(u, 'Inicio de sesión');
    return { user: pub(u) };
  });
  R('POST', '/api/logout', undefined, ({ user }) => { if (user) log(user, 'Cierre de sesión'); sessionStorage.removeItem(SES); return { ok: true }; });
  R('GET', '/api/me', 'any', ({ user }) => ({ user: pub(user), modulos: modulos.filter(m => !m.roles || m.roles.includes(user.rol)) }));

  R('GET', '/api/eventos', 'any', ({ user }) => {
    log(user, 'Consultó la agenda');
    return [...db.eventos].sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || '')));
  });
  R('POST', '/api/eventos', 'editor', ({ body, user }) => {
    const nuevo = { id: uid(), ...limpiar(body), archivos: [] };
    db.eventos.push(nuevo); log(user, 'Creó evento', resumen(nuevo));
    return nuevo;
  });
  R('PUT', '/api/eventos/:id', 'editor', ({ params, body, user }) => {
    const ev = evento(params.id), e = limpiar(body), antes = { ...ev };
    Object.assign(ev, e);
    const dif = Object.keys(e).filter(k => antes[k] !== e[k]).map(k => `${k}: "${String(antes[k]).slice(0, 60)}" → "${String(e[k]).slice(0, 60)}"`);
    log(user, 'Editó evento', resumen(antes) + (dif.length ? ' | ' + dif.join('; ') : ' | sin cambios'));
    return ev;
  });
  R('DELETE', '/api/eventos/:id', 'editor', ({ params, user }) => {
    const ev = evento(params.id);
    ev.archivos.forEach(a => delete db.archivos[a.id]);
    db.eventos.splice(db.eventos.indexOf(ev), 1);
    log(user, 'Eliminó evento', `${resumen(ev)} con ${ev.archivos.length} archivo(s)`);
    return { ok: true };
  });
  R('POST', '/api/eventos/:id/archivos', 'editor', async ({ params, body, user }) => {
    const ev = evento(params.id), f = body.file;
    const ext = (/\.[^.]+$/.exec(f.name) || [''])[0].toLowerCase();
    if (!TIPOS[ext]) throw new Err(400, 'Solo se permiten PDF e imágenes (png, jpg, gif, webp)');
    if (f.size > MAX_BYTES) throw new Err(413, 'En modo prueba el archivo puede pesar hasta 1.5 MB');
    const url = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(f); });
    const a = { id: uid() + ext, nombre: f.name.slice(0, 120), mime: TIPOS[ext] };
    db.archivos[a.id] = url; ev.archivos.push(a);
    try { log(user, 'Adjuntó archivo', `${a.nombre} → ${resumen(ev)}`); }
    catch (e) { delete db.archivos[a.id]; ev.archivos.pop(); throw e; }
    return a;
  });
  R('DELETE', '/api/eventos/:id/archivos/:aid', 'editor', ({ params, user }) => {
    const ev = evento(params.id), i = ev.archivos.findIndex(a => a.id === params.aid);
    if (i < 0) throw new Err(404, 'Archivo no encontrado');
    const [q] = ev.archivos.splice(i, 1); delete db.archivos[q.id];
    log(user, 'Quitó archivo', `${q.nombre} de ${resumen(ev)}`);
    return { ok: true };
  });

  R('GET', '/api/usuarios', 'admin', () => db.usuarios.map(pub));
  R('POST', '/api/usuarios', 'admin', ({ body: b, user }) => {
    const nombre = txt(b.nombre, 60), usuario = String(b.usuario ?? '').trim().toLowerCase(), clave = String(b.clave ?? '');
    const rol = PERFIL[b.rol] ? b.rol : 'lector';
    if (!nombre) throw new Err(400, 'El nombre es obligatorio');
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new Err(400, 'El usuario debe tener 3 a 30 letras, números, punto, guion o guion bajo (sin espacios)');
    if (clave.length < 3) throw new Err(400, 'La contraseña debe tener al menos 3 caracteres');
    if (db.usuarios.some(u => u.usuario === usuario)) throw new Err(400, 'Ese usuario ya existe');
    const u = { id: uid(), nombre, usuario, rol, clave }; db.usuarios.push(u);
    log(user, 'Creó usuario', `${usuario} (${nombre}) con perfil ${PERFIL[rol]}`);
    return pub(u);
  });
  R('PUT', '/api/usuarios/:id', 'admin', ({ params, body: b, user }) => {
    const u = db.usuarios.find(x => x.id === params.id); if (!u) throw new Err(404, 'Usuario no encontrado');
    const cambios = [];
    if (b.rol !== undefined) {
      if (!PERFIL[b.rol]) throw new Err(400, 'Perfil no válido');
      if (u.rol === 'admin' && b.rol !== 'admin' && admins() <= 1) throw new Err(400, 'Debe quedar al menos un administrador');
      if (b.rol !== u.rol) { cambios.push(`perfil ${PERFIL[u.rol]} → ${PERFIL[b.rol]}`); u.rol = b.rol; }
    }
    if (b.nombre !== undefined) {
      const n = txt(b.nombre, 60); if (!n) throw new Err(400, 'El nombre es obligatorio');
      if (n !== u.nombre) { cambios.push(`nombre "${u.nombre}" → "${n}"`); u.nombre = n; }
    }
    if (b.clave) {
      if (String(b.clave).length < 3) throw new Err(400, 'La contraseña debe tener al menos 3 caracteres');
      u.clave = String(b.clave); cambios.push('contraseña');
    }
    log(user, 'Modificó usuario', `${u.usuario}: ${cambios.join(', ') || 'sin cambios'}`);
    return pub(u);
  });
  R('DELETE', '/api/usuarios/:id', 'admin', ({ params, user }) => {
    if (params.id === user.id) throw new Err(400, 'No puedes eliminar tu propio usuario');
    const i = db.usuarios.findIndex(x => x.id === params.id); if (i < 0) throw new Err(404, 'Usuario no encontrado');
    const [u] = db.usuarios.splice(i, 1);
    log(user, 'Eliminó usuario', `${u.usuario} (${u.nombre})`);
    return { ok: true };
  });

  // Bloqueo de IP: en la versión web es solo una simulación (no hay IP de cliente ni servidor que bloquee)
  const ipValida = s => (/^(\d{1,3}\.){3}\d{1,3}(\/(8|9|[12]\d|3[0-2]))?$/.test(s) && s.split('/')[0].split('.').every(n => +n <= 255)) || (/^[0-9a-f:]{3,39}$/.test(s) && s.includes(':'));
  R('GET', '/api/ips', 'admin', () => { db.ips ||= []; return { mia: 'navegador (simulado)', lista: db.ips }; });
  R('POST', '/api/ips', 'admin', ({ body: b, user }) => {
    db.ips ||= [];
    const regla = String(b.ip ?? '').trim().toLowerCase(), motivo = txt(b.motivo, 200);
    if (!ipValida(regla)) throw new Err(400, 'Escribe una IP válida (ej. 203.0.113.5) o un rango IPv4 (ej. 203.0.113.0/24, mínimo /8)');
    if (db.ips.some(r => r.ip === regla)) throw new Err(400, 'Esa IP ya está bloqueada');
    const r = { id: uid(), ip: regla, motivo, fecha: new Date().toISOString(), por: user.usuario }; db.ips.push(r);
    log(user, 'Bloqueó IP', regla + (motivo ? ' (' + motivo + ')' : ''));
    return r;
  });
  R('DELETE', '/api/ips/:id', 'admin', ({ params, user }) => {
    db.ips ||= [];
    const i = db.ips.findIndex(r => r.id === params.id); if (i < 0) throw new Err(404, 'Regla no encontrada');
    const [r] = db.ips.splice(i, 1); log(user, 'Desbloqueó IP', r.ip);
    return { ok: true };
  });

  R('GET', '/api/bitacora', 'admin', ({ query }) => {
    const q = (query.get('q') || '').toLowerCase(), usuario = query.get('usuario') || '', desde = query.get('desde') || '', hasta = query.get('hasta') || '';
    const usuarios = [...new Set(db.bitacora.map(e => e.usuario))].sort();
    const f = db.bitacora.filter(e => (!usuario || e.usuario === usuario) && (!desde || e.t >= desde) && (!hasta || e.t <= hasta) &&
      (!q || (e.accion + ' ' + e.detalle + ' ' + e.usuario + ' ' + e.nombre).toLowerCase().includes(q))).reverse();
    const paginas = Math.max(1, Math.ceil(f.length / 50));
    const pagina = Math.min(Math.max(parseInt(query.get('pagina')) || 1, 1), paginas);
    return { total: f.length, pagina, paginas, usuarios, items: f.slice((pagina - 1) * 50, pagina * 50) };
  });

  // ---- Interfaz usada por app.js ----
  async function api(url, opts = {}) {
    const u = new URL(String(url).replace(/^\//, ''), 'http://x/');
    const metodo = opts.method || 'GET', user = yo();
    const r = rutas.find(x => x.m === metodo && x.rx.test(u.pathname));
    if (!r) throw new Err(404, 'No existe');
    if (r.roles && !user) throw new Err(401, 'Inicia sesión');
    const ok = !r.roles || r.roles === 'any' || (r.roles === 'editor' && ['editor', 'admin'].includes(user.rol)) || (r.roles === 'admin' && user.rol === 'admin');
    if (!ok) { log(user, 'Acceso denegado', metodo + ' ' + u.pathname); throw new Err(403, 'No tienes permiso para hacer esto'); }
    const m = r.rx.exec(u.pathname), params = {};
    r.keys.forEach((k, i) => params[k] = m[i + 1]);
    const out = await r.fn({ params, query: u.searchParams, body: opts.json || opts.body || {}, user });
    return JSON.parse(JSON.stringify(out ?? {}));
  }

  const blobs = new Map();
  function urlArchivo(id) {
    if (!db.archivos[id]) return '#';
    const a = db.eventos.flatMap(e => e.archivos.map(x => [e, x])).find(([, x]) => x.id === id);
    if (a) log(yo(), 'Vio archivo', `${a[1].nombre} (${resumen(a[0])})`);
    if (!blobs.has(id)) {
      const [cab, b64] = db.archivos[id].split(','), bin = atob(b64), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      blobs.set(id, URL.createObjectURL(new Blob([bytes], { type: /data:(.*?);/.exec(cab)[1] })));
    }
    return blobs.get(id);
  }

  const subir = (url, file) => api(url, { method: 'POST', json: { file } });
  const reset = () => { localStorage.removeItem(KEY); sessionStorage.removeItem(SES); location.reload(); };
  return { api, subir, urlArchivo, reset };
}
