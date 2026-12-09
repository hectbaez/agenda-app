// Usuarios, contraseñas y sesiones.
// Perfiles (rol): 'admin' (todo + usuarios + bitácora), 'editor' (registra/edita eventos), 'lector' (solo ve).
const crypto = require('crypto');
const store = require('./store');

const ROLES = ['admin', 'editor', 'lector'];
const seed = require('./seed');
const users = store.collection('usuarios', seed.usuarios(hash)); // en modo prueba se siembra desde datos-prueba.json
const sessions = new Map(); // token -> { id, exp }
const intentos = new Map(); // ip -> { n, hasta }  (freno a fuerza bruta)

function hash(clave, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(String(clave), salt, 32).toString('hex');
}
function verify(clave, stored) {
  const [salt, h] = stored.split(':');
  const calc = crypto.scryptSync(String(clave), salt, 32);
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}
const FALSO = hash('x'); // para gastar el mismo tiempo cuando el usuario no existe

const limpiarUsuario = s => String(s ?? '').trim().toLowerCase();
const slug = s => limpiarUsuario(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]/g, '').slice(0, 30);

// Primer arranque: un administrador de ejemplo
if (users.length === 0) {
  // En un servidor público define AGENDA_ADMIN_CLAVE para que la contraseña inicial no sea la de ejemplo
  const inicial = process.env.AGENDA_ADMIN_CLAVE || '1234';
  users.push({ id: crypto.randomUUID(), nombre: 'Administrador', usuario: 'admin', rol: 'admin', clave: hash(inicial), cambiarClave: true }); // debe cambiarla al entrar
  store.save('usuarios');
  console.log(process.env.AGENDA_ADMIN_CLAVE
    ? 'Usuario creado: admin (contraseña de AGENDA_ADMIN_CLAVE). Cámbiala desde el módulo Usuarios.'
    : 'Usuario creado: admin / contraseña 1234. Cámbiala desde el módulo Usuarios.');
}

// Migración de versiones anteriores (perfiles sin usuario, PIN -> clave, primer admin)
(function migrar() {
  let cambio = false;
  for (const u of users) {
    if (!u.usuario) {
      const base = slug(u.nombre) || 'usuario';
      let c = base, i = 2;
      while (users.some(x => x !== u && x.usuario === c)) c = base + i++;
      u.usuario = c; cambio = true;
    }
    if (u.pin && !u.clave) { u.clave = u.pin; delete u.pin; cambio = true; }
  }
  if (!users.some(u => u.rol === 'admin')) {
    const e = users.find(u => u.rol === 'editor') || users[0];
    if (e) { e.rol = 'admin'; cambio = true; }
  }
  if (cambio) store.save('usuarios');
})();

function login(usuario, clave, ip) {
  const lim = intentos.get(ip);
  if (lim && lim.n >= 5 && Date.now() < lim.hasta) return { error: 'Demasiados intentos. Espera un minuto.' };
  const u = users.find(x => x.usuario === limpiarUsuario(usuario));
  const ok = verify(clave ?? '', u ? u.clave : FALSO) && u;
  if (!ok) {
    const n = (lim && Date.now() < lim.hasta ? lim.n : 0) + 1;
    intentos.set(ip, { n, hasta: Date.now() + 60000 });
    return { error: 'Usuario o contraseña incorrectos' };
  }
  intentos.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { id: u.id, exp: Date.now() + 12 * 3600e3 });
  return { token, user: pub(u) };
}

function pub(u) { return { id: u.id, nombre: u.nombre, usuario: u.usuario, rol: u.rol, cambiarClave: !!u.cambiarClave }; }

// El usuario cambia su propia contraseña (obligatorio en el primer acceso si u.cambiarClave)
function cambiarClave(id, actual, nueva, ip, req) {
  const u = users.find(x => x.id === id);
  if (!u) return { error: 'Usuario no encontrado' };
  const k = 'clave:' + id, lim = intentos.get(k);
  if (lim && lim.n >= 5 && Date.now() < lim.hasta) return { error: 'Demasiados intentos. Espera un minuto.' };
  let ok = false;
  try { ok = verify(String(actual ?? ''), u.clave); } catch {}
  if (!ok) {
    intentos.set(k, { n: (lim && Date.now() < lim.hasta ? lim.n : 0) + 1, hasta: Date.now() + 60000 });
    return { error: 'La contraseña actual no es correcta' };
  }
  intentos.delete(k);
  nueva = String(nueva ?? '');
  if (nueva.length < 3) return { error: 'La contraseña nueva debe tener al menos 3 caracteres' };
  if (nueva.length > 200) return { error: 'La contraseña nueva es demasiado larga' };
  if (nueva === String(actual)) return { error: 'La contraseña nueva debe ser distinta de la actual' };
  u.clave = hash(nueva);
  delete u.cambiarClave;
  store.save('usuarios');
  cerrarSesiones(u.id, cookie(req)); // cierra sus otras sesiones; esta sigue abierta
  return { user: pub(u) };
}

function cookie(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return m && m[1];
}

function fromRequest(req) {
  const t = cookie(req);
  if (!t) return null;
  const s = sessions.get(t);
  if (!s || s.exp < Date.now()) { sessions.delete(t); return null; }
  const u = users.find(x => x.id === s.id);
  if (!u) sessions.delete(t);
  return u ? pub(u) : null;
}

function logout(req) { const t = cookie(req); if (t) sessions.delete(t); }

// Cierra las sesiones de un usuario (al borrarlo o cambiarle la contraseña)
function cerrarSesiones(id, salvo) { for (const [t, s] of sessions) if (s.id === id && t !== salvo) sessions.delete(t); }

module.exports = { users, ROLES, hash, login, logout, fromRequest, cerrarSesiones, cambiarClave, pub, limpiarUsuario };
