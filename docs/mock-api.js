// API simulada para el MODO PRUEBA ESTÁTICO (GitHub Pages): no hay servidor, así que la "base de datos" es un archivo .json.
//  - Con "almacen" (config.json): el archivo vive en una rama de GitHub (agenda-db.json) y lo ven todos los dispositivos.
//    Leer no requiere nada; guardar requiere un token de GitHub que cada dispositivo pega una vez (se queda solo en ese dispositivo).
//  - Sin "almacen": todo se guarda en el navegador (localStorage), a partir de datos-prueba.json.
// Replica las reglas del servidor real (perfiles, permisos y bitácora). Solo para pruebas.
const KEY = 'agenda_prueba_v1', SES = 'agenda_prueba_sesion', TOKEN = 'agenda_gh_token';
const PERFIL = { admin: 'Administrador', editor: 'Editor', lector: 'Solo lectura' };
const TIPOS = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const GIF_VACIO = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
class Err extends Error { constructor(status, msg, extra) { super(msg); this.status = status; Object.assign(this, extra); } }

// base64 <-> bytes / texto UTF-8
const aB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const deB64 = b64 => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0));

export function crearMock(semilla, modulos, almacen) {
  const remoto = !!almacen;
  const MAX_BYTES = remoto ? 5 * 1024 * 1024 : 1.5 * 1024 * 1024; // en el navegador solo cabe poco; en GitHub, algo más
  const MAX_BITACORA = remoto ? 500 : 2000;
  let db = null, sha = null, ultimo = 0, sucio = false, ultimaAccion = 'cambio';
  const tras = []; // tareas que se ejecutan solo si el guardado tuvo éxito

  const token = () => localStorage.getItem(TOKEN) || '';
  const API = remoto ? (almacen.api || 'https://api.github.com') : '';
  const ruta = p => `${API}/repos/${almacen.repo}/contents/${p}`;
  const cab = (extra = {}) => ({ Accept: 'application/vnd.github+json', ...(token() ? { Authorization: 'Bearer ' + token() } : {}), ...extra });

  function semillaDb() {
    return {
      version: semilla.version,
      usuarios: semilla.usuarios.map(u => ({ id: uid(), ...u })),
      eventos: semilla.eventos.map(({ dia, ...e }) => {
        const d = new Date(); d.setDate(d.getDate() + dia);
        return { id: uid(), hora: '', lugar: '', descripcion: '', ...e, fecha: ymd(d), archivos: [] };
      }),
      bitacora: [], ips: [], archivos: {},
    };
  }

  // ---- Almacenamiento ----
  if (!remoto) {
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
    // Si cambió la versión de datos-prueba.json, este dispositivo descarta lo guardado y vuelve a los datos del archivo
    if (!db || db.version !== semilla.version) { db = semillaDb(); localStorage.setItem(KEY, JSON.stringify(db)); }
  }

  async function refrescar(forzar) {
    if (!remoto || (!forzar && db && Date.now() - ultimo < 2500)) return;
    let r;
    try { r = await fetch(`${ruta(almacen.archivo)}?ref=${almacen.rama}`, { headers: cab(), cache: 'no-cache' }); }
    catch { throw new Err(503, 'No hay conexión con GitHub'); }
    if (r.status === 404) { db = semillaDb(); sha = null; ultimo = Date.now(); return; } // aún no existe: se crea al primer guardado
    if (!r.ok) throw new Err(r.status, `No se pudieron leer los datos compartidos de GitHub (${r.status})`);
    const j = await r.json();
    let texto;
    if (j.content) texto = new TextDecoder().decode(deB64(j.content));
    else texto = await (await fetch(`${ruta(almacen.archivo)}?ref=${almacen.rama}`, { headers: cab({ Accept: 'application/vnd.github.raw+json' }), cache: 'no-cache' })).text();
    db = JSON.parse(texto); sha = j.sha; ultimo = Date.now();
    db.ips ||= []; db.bitacora ||= [];
  }

  async function putGithub(rutaArchivo, bytes, mensaje, shaActual) {
    if (!token()) throw new Err(403, 'Este dispositivo no puede guardar cambios: toca «Conectar» en la franja amarilla de arriba y pega tu token de GitHub.');
    let r;
    try {
      r = await fetch(ruta(rutaArchivo), { method: 'PUT', headers: cab({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ message: mensaje, content: aB64(bytes), branch: almacen.rama, ...(shaActual ? { sha: shaActual } : {}) }) });
    } catch { throw new Err(503, 'No hay conexión con GitHub'); }
    if (r.status === 409 || r.status === 422) throw new Err(r.status, 'Los datos cambiaron en otro dispositivo', { conflicto: true });
    if (r.status === 401) throw new Err(401, 'El token de GitHub no es válido o venció. Desconéctalo y vuelve a conectar.', { token: true });
    if (!r.ok) throw new Err(r.status, `GitHub rechazó el guardado (${r.status}). ¿El token tiene permiso de escritura sobre el repositorio?`);
    return (await r.json()).content.sha;
  }

  async function persistir() {
    if (db.bitacora.length > MAX_BITACORA) db.bitacora.splice(0, db.bitacora.length - MAX_BITACORA);
    if (!remoto) {
      try { localStorage.setItem(KEY, JSON.stringify(db)); }
      catch { throw new Err(413, 'Se llenó el almacenamiento del navegador. Restablece los datos de prueba.'); }
      return;
    }
    sha = await putGithub(almacen.archivo, new TextEncoder().encode(JSON.stringify(db, null, 2)), 'Agenda: ' + ultimaAccion, sha);
    ultimo = Date.now();
  }

  // ---- Utilidades ----
  const pub = u => ({ id: u.id, nombre: u.nombre, usuario: u.usuario, rol: u.rol });
  // Sesión en este dispositivo: dura 48 h y se renueva mientras se use (guardada en localStorage)
  const SESION_MS = 48 * 3600e3;
  const sesSet = id => localStorage.setItem(SES, JSON.stringify({ id, exp: Date.now() + SESION_MS }));
  const sesQuitar = () => localStorage.removeItem(SES);
  const sesGet = () => {
    try {
      const s = JSON.parse(localStorage.getItem(SES) || 'null');
      if (s && s.exp > Date.now()) { if (s.exp - Date.now() < SESION_MS - 3600e3) sesSet(s.id); return s.id; }
    } catch {}
    return null;
  };
  const yo = () => db.usuarios.find(u => u.id === sesGet());
  const log = (user, accion, detalle = '') => {
    db.bitacora.push({ t: new Date().toISOString(), usuario: user?.usuario || '-', nombre: user?.nombre || '', rol: user?.rol || '', ip: 'navegador', accion, detalle: String(detalle).slice(0, 500) });
    ultimaAccion = accion + (detalle ? ' · ' + String(detalle).slice(0, 60) : ''); sucio = true;
  };
  // Consultas: en GitHub no se anotan (cada anotación sería un commit)
  const logLeer = (user, accion, detalle) => { if (!remoto) log(user, accion, detalle); };
  const marcar = () => { sucio = true; };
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

  // Archivos adjuntos: en GitHub son archivos aparte (archivos/<id>) en la misma rama; en local, dentro del JSON del navegador
  const subidos = new WeakMap(); // File -> metadatos (evita volver a subirlo si se reintenta por un conflicto)
  const borrarRemoto = async id => {
    try {
      const m = await fetch(`${ruta('archivos/' + id)}?ref=${almacen.rama}`, { headers: cab(), cache: 'no-cache' });
      if (!m.ok) return;
      await fetch(ruta('archivos/' + id), { method: 'DELETE', headers: cab({ 'Content-Type': 'application/json' }), body: JSON.stringify({ message: 'Agenda: borra archivo ' + id, sha: (await m.json()).sha, branch: almacen.rama }) });
    } catch {}
  };
  const quitarArchivo = id => { if (remoto) tras.push(() => borrarRemoto(id)); else delete db.archivos[id]; };

  // ---- Rutas (mismo contrato que el servidor real) ----
  const rutas = [];
  const R = (m, p, roles, fn) => rutas.push({ m, roles, fn, keys: [...p.matchAll(/:(\w+)/g)].map(x => x[1]), rx: new RegExp('^' + p.replace(/:(\w+)/g, '([^/]+)') + '$') });
  const BLANDAS = new Set(['POST /api/login', 'POST /api/logout']); // si no se pueden guardar (sin token), no fallan

  R('POST', '/api/login', undefined, ({ body }) => {
    const usuario = String(body.usuario ?? '').trim().toLowerCase();
    const u = db.usuarios.find(x => x.usuario === usuario);
    if (!u || u.clave !== String(body.clave ?? '')) {
      log({ usuario: usuario.slice(0, 40) }, 'Inicio de sesión fallido', 'Usuario o contraseña incorrectos');
      throw new Err(401, 'Usuario o contraseña incorrectos', { guardar: true });
    }
    sesSet(u.id);
    log(u, 'Inicio de sesión');
    return { user: pub(u) };
  });
  R('POST', '/api/logout', undefined, ({ user }) => { if (user) log(user, 'Cierre de sesión'); sesQuitar(); return { ok: true }; });
  R('GET', '/api/me', 'any', ({ user }) => ({ user: pub(user), modulos: modulos.filter(m => !m.roles || m.roles.includes(user.rol)) }));

  R('POST', '/api/clave', 'any', ({ body, user }) => {
    const u = db.usuarios.find(x => x.id === user.id), nueva = String(body.nueva ?? '');
    if (!u || u.clave !== String(body.actual ?? '')) throw new Err(400, 'La contraseña actual no es correcta');
    if (nueva.length < 3) throw new Err(400, 'La contraseña nueva debe tener al menos 3 caracteres');
    if (nueva === u.clave) throw new Err(400, 'La contraseña nueva debe ser distinta de la actual');
    u.clave = nueva; delete u.cambiarClave;
    log(u, 'Cambió su contraseña');
    return { user: pub(u) };
  });

  // Alarmas: preferencias por usuario (mismas reglas que el servidor)
  const AVISOS_OK = [0, 5, 10, 15, 30, 60, 120, 1440], SONIDOS = ['campana', 'bocina', 'digital'];
  const alarmasDe = u => ({ activa: true, avisos: [60], sonido: 'campana', volumen: 0.8, ...(u.alarmas || {}) });
  R('GET', '/api/preferencias', 'any', ({ user }) => ({ alarmas: alarmasDe(db.usuarios.find(x => x.id === user.id)) }));
  R('PUT', '/api/preferencias', 'any', ({ body, user }) => {
    const b = body.alarmas ?? {};
    const avisos = [...new Set((Array.isArray(b.avisos) ? b.avisos : []).map(Number).filter(n => AVISOS_OK.includes(n)))].sort((x, y) => x - y);
    const a = { activa: !!b.activa, avisos, sonido: SONIDOS.includes(b.sonido) ? b.sonido : 'campana', volumen: Math.min(1, Math.max(0.1, Number(b.volumen) || 0.8)) };
    db.usuarios.find(x => x.id === user.id).alarmas = a;
    log(user, 'Configuró sus alarmas', a.activa ? `avisos: ${avisos.join(', ') || 'ninguno'} min antes` : 'desactivadas');
    return { alarmas: a };
  });

  R('GET', '/api/eventos', 'any', ({ user, query }) => {
    if (!query.get('auto')) logLeer(user, 'Consultó la agenda'); // auto=1: refresco de las alarmas, no se anota
    return [...db.eventos].sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || '')));
  });
  // Estado: activo (por omisión), cancelado o pospuesto. Los dos últimos son solo lectura y sin alarmas.
  const ESTADOS = ['activo', 'cancelado', 'pospuesto'];
  const estadoDe = e => ESTADOS.includes(e.estado) ? e.estado : 'activo';
  const soloActivo = ev => { if (estadoDe(ev) !== 'activo') throw new Err(409, `El evento está ${estadoDe(ev)}: es de solo lectura. Reactívalo para modificarlo.`); };
  R('POST', '/api/eventos', 'editor', ({ body, user }) => {
    const nuevo = { id: uid(), ...limpiar(body), estado: 'activo', archivos: [] };
    db.eventos.push(nuevo); log(user, 'Creó evento', resumen(nuevo));
    return nuevo;
  });
  R('PUT', '/api/eventos/:id/estado', 'editor', ({ params, body, user }) => {
    const ev = evento(params.id), nuevo = String(body.estado || ''), antes = estadoDe(ev);
    if (!ESTADOS.includes(nuevo)) throw new Err(400, 'Estado no válido');
    if (antes !== nuevo) { ev.estado = nuevo; log(user, 'Cambió estado de evento', `${resumen(ev)} | estado: "${antes}" → "${nuevo}"`); }
    return ev;
  });
  R('PUT', '/api/eventos/:id', 'editor', ({ params, body, user }) => {
    const ev = evento(params.id); soloActivo(ev);
    const e = limpiar(body), antes = { ...ev };
    Object.assign(ev, e);
    const dif = Object.keys(e).filter(k => antes[k] !== e[k]).map(k => `${k}: "${String(antes[k]).slice(0, 60)}" → "${String(e[k]).slice(0, 60)}"`);
    log(user, 'Editó evento', resumen(antes) + (dif.length ? ' | ' + dif.join('; ') : ' | sin cambios'));
    return ev;
  });
  R('DELETE', '/api/eventos/:id', 'editor', ({ params, user }) => {
    const ev = evento(params.id);
    ev.archivos.forEach(a => quitarArchivo(a.id));
    db.eventos.splice(db.eventos.indexOf(ev), 1);
    log(user, 'Eliminó evento', `${resumen(ev)} con ${ev.archivos.length} archivo(s)`);
    return { ok: true };
  });
  R('POST', '/api/eventos/:id/archivos', 'editor', async ({ params, body, user }) => {
    const ev = evento(params.id), f = body.file; soloActivo(ev);
    const ext = (/\.[^.]+$/.exec(f.name) || [''])[0].toLowerCase();
    if (!TIPOS[ext]) throw new Err(400, 'Solo se permiten PDF e imágenes (png, jpg, gif, webp)');
    if (f.size > MAX_BYTES) throw new Err(413, `En modo prueba el archivo puede pesar hasta ${MAX_BYTES / 1024 / 1024} MB`);
    let a = subidos.get(f);
    if (!a) {
      a = { id: uid() + ext, nombre: f.name.slice(0, 120), mime: TIPOS[ext] };
      if (remoto) await putGithub('archivos/' + a.id, new Uint8Array(await f.arrayBuffer()), 'Agenda: adjunta ' + a.nombre);
      else db.archivos[a.id] = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(f); });
      subidos.set(f, a);
    }
    ev.archivos.push({ ...a });
    log(user, 'Adjuntó archivo', `${a.nombre} → ${resumen(ev)}`);
    return a;
  });
  R('DELETE', '/api/eventos/:id/archivos/:aid', 'editor', ({ params, user }) => {
    const ev = evento(params.id), i = ev.archivos.findIndex(a => a.id === params.aid);
    if (i < 0) throw new Err(404, 'Archivo no encontrado');
    soloActivo(ev);
    const [q] = ev.archivos.splice(i, 1); quitarArchivo(q.id);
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
  R('GET', '/api/ips', 'admin', () => ({ mia: 'navegador (simulado)', lista: db.ips }));
  R('POST', '/api/ips', 'admin', ({ body: b, user }) => {
    const regla = String(b.ip ?? '').trim().toLowerCase(), motivo = txt(b.motivo, 200);
    if (!ipValida(regla)) throw new Err(400, 'Escribe una IP válida (ej. 203.0.113.5) o un rango IPv4 (ej. 203.0.113.0/24, mínimo /8)');
    if (db.ips.some(r => r.ip === regla)) throw new Err(400, 'Esa IP ya está bloqueada');
    const r = { id: uid(), ip: regla, motivo, fecha: new Date().toISOString(), por: user.usuario }; db.ips.push(r);
    log(user, 'Bloqueó IP', regla + (motivo ? ' (' + motivo + ')' : ''));
    return r;
  });
  R('DELETE', '/api/ips/:id', 'admin', ({ params, user }) => {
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
  const clon = o => JSON.parse(JSON.stringify(o ?? {}));

  async function api(url, opts = {}) {
    const u = new URL(String(url).replace(/^\//, ''), 'http://x/');
    const metodo = opts.method || 'GET';
    const r = rutas.find(x => x.m === metodo && x.rx.test(u.pathname));
    if (!r) throw new Err(404, 'No existe');
    const blando = BLANDAS.has(metodo + ' ' + u.pathname);
    await refrescar(); // siempre se trabaja con la última versión del archivo
    for (let intento = 0; ; intento++) {
      const user = yo();
      if (r.roles && !user) throw new Err(401, 'Inicia sesión');
      const ok = !r.roles || r.roles === 'any' || (r.roles === 'editor' && ['editor', 'admin'].includes(user.rol)) || (r.roles === 'admin' && user.rol === 'admin');
      sucio = false; tras.length = 0;
      if (!ok) {
        log(user, 'Acceso denegado', metodo + ' ' + u.pathname);
        try { await persistir(); } catch {}
        throw new Err(403, 'No tienes permiso para hacer esto');
      }
      const m = r.rx.exec(u.pathname), params = {};
      r.keys.forEach((k, i) => params[k] = m[i + 1]);
      let salida, fallo = null;
      try { salida = await r.fn({ params, query: u.searchParams, body: opts.json || opts.body || {}, user }); }
      catch (e) { fallo = e; }
      if (sucio) { // hay algo que guardar (el cambio y/o su anotación en la bitácora)
        try { await persistir(); const t = tras.splice(0); t.forEach(f => f()); }
        catch (e) {
          if (remoto) await refrescar(true).catch(() => {}); // descarta lo que no se pudo guardar
          if (e.conflicto && intento < 2) continue;         // otro dispositivo guardó antes: se reintenta sobre lo último
          if (!blando && !fallo) throw e;
        }
      }
      if (fallo) throw fallo;
      return clon(salida);
    }
  }

  const blobs = new Map();
  function urlArchivo(id) {
    if (blobs.has(id)) return blobs.get(id);
    const ext = (/\.[^.]+$/.exec(id) || [''])[0].toLowerCase();
    if (!remoto) {
      if (!db.archivos[id]) return '#';
      const a = db.eventos.flatMap(e => e.archivos.map(x => [e, x])).find(([, x]) => x.id === id);
      if (a) logLeer(yo(), 'Vio archivo', `${a[1].nombre} (${resumen(a[0])})`);
      const [cab0, b64] = db.archivos[id].split(',');
      blobs.set(id, URL.createObjectURL(new Blob([deB64(b64)], { type: /data:(.*?);/.exec(cab0)[1] })));
      return blobs.get(id);
    }
    // GitHub: se descarga aparte y se pone en su lugar cuando llega
    if (!urlArchivo.pendientes) urlArchivo.pendientes = new Set();
    if (!urlArchivo.pendientes.has(id)) {
      urlArchivo.pendientes.add(id);
      fetch(`${ruta('archivos/' + id)}?ref=${almacen.rama}`, { headers: cab({ Accept: 'application/vnd.github.raw+json' }), cache: 'force-cache' })
        .then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(b => {
          const url = URL.createObjectURL(new Blob([b], { type: TIPOS[ext] || b.type }));
          blobs.set(id, url);
          document.querySelectorAll('[data-arch]').forEach(el => {
            if (el.dataset.arch !== id) return;
            if (el.tagName === 'IMG' || el.tagName === 'IFRAME') el.src = url; else el.href = url;
          });
        }).catch(() => urlArchivo.pendientes.delete(id));
    }
    return GIF_VACIO;
  }

  const subir = (url, file) => api(url, { method: 'POST', json: { file } });

  // ---- Estado y conexión con GitHub (para la franja de arriba) ----
  const estado = () => ({
    remoto, conToken: !!token(),
    url: remoto ? `https://github.com/${almacen.repo}/blob/${almacen.rama}/${almacen.archivo}` : '',
  });
  async function conectar(t) {
    t = String(t || '').trim();
    if (!t) throw new Err(400, 'No pegaste ningún token');
    const r = await fetch(`${API}/repos/${almacen.repo}`, { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + t }, cache: 'no-store' });
    if (r.status === 401) throw new Err(401, 'GitHub no aceptó ese token (inválido o vencido).');
    if (!r.ok) throw new Err(r.status, 'No se pudo comprobar el token (' + r.status + ').');
    if (!(await r.json()).permissions?.push) throw new Err(403, 'El token es válido pero no tiene permiso de escritura (Contents: Read and write) sobre este repositorio.');
    localStorage.setItem(TOKEN, t);
  }
  const desconectar = () => localStorage.removeItem(TOKEN);

  async function reset() {
    if (!remoto) { localStorage.removeItem(KEY); sesQuitar(); location.reload(); return; }
    await refrescar(true);
    db = semillaDb(); db.bitacora = [];
    ultimaAccion = 'restablece los datos de prueba';
    await persistir();
    sesQuitar(); location.reload();
  }
  return { api, subir, urlArchivo, reset, estado, conectar, desconectar };
}
