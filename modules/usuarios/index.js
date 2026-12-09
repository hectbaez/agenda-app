// Módulo Usuarios (solo administradores): crear usuarios, asignar perfil, cambiar contraseña, eliminar.
const crypto = require('crypto');

const PERFIL = { admin: 'Administrador', editor: 'Editor', lector: 'Solo lectura' };

module.exports = ({ route, send, json, store, auth }) => {
  const { users, hash } = auth;
  const guardar = () => store.save('usuarios');
  const admins = () => users.filter(u => u.rol === 'admin').length;

  route('GET', '/api/usuarios', 'admin', (req, res) => send(res, 200, users.map(auth.pub)));

  route('POST', '/api/usuarios', 'admin', async (req, res, { log }) => {
    const b = await json(req);
    const nombre = String(b.nombre ?? '').trim().slice(0, 60);
    const usuario = auth.limpiarUsuario(b.usuario);
    const clave = String(b.clave ?? '');
    const rol = auth.ROLES.includes(b.rol) ? b.rol : 'lector';
    if (!nombre) return send(res, 400, { error: 'El nombre es obligatorio' });
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return send(res, 400, { error: 'El usuario debe tener 3 a 30 letras, números, punto, guion o guion bajo (sin espacios)' });
    if (clave.length < 3) return send(res, 400, { error: 'La contraseña debe tener al menos 3 caracteres' });
    if (users.some(u => u.usuario === usuario)) return send(res, 400, { error: 'Ese usuario ya existe' });
    const u = { id: crypto.randomUUID(), nombre, usuario, rol, clave: hash(clave), cambiarClave: true }; // la cambia en su primer acceso
    users.push(u); guardar();
    log('Creó usuario', `${usuario} (${nombre}) con perfil ${PERFIL[rol]}`);
    send(res, 201, auth.pub(u));
  });

  route('PUT', '/api/usuarios/:id', 'admin', async (req, res, { params, user, log }) => {
    const u = users.find(x => x.id === params.id);
    if (!u) return send(res, 404, { error: 'Usuario no encontrado' });
    const b = await json(req);
    const cambios = [];
    if (b.rol !== undefined) {
      if (!auth.ROLES.includes(b.rol)) return send(res, 400, { error: 'Perfil no válido' });
      if (u.rol === 'admin' && b.rol !== 'admin' && admins() <= 1) return send(res, 400, { error: 'Debe quedar al menos un administrador' });
      if (b.rol !== u.rol) { cambios.push(`perfil ${PERFIL[u.rol]} → ${PERFIL[b.rol]}`); u.rol = b.rol; }
    }
    if (b.nombre !== undefined) {
      const n = String(b.nombre).trim().slice(0, 60);
      if (!n) return send(res, 400, { error: 'El nombre es obligatorio' });
      if (n !== u.nombre) { cambios.push(`nombre "${u.nombre}" → "${n}"`); u.nombre = n; }
    }
    if (b.clave) {
      if (String(b.clave).length < 3) return send(res, 400, { error: 'La contraseña debe tener al menos 3 caracteres' });
      u.clave = hash(String(b.clave));
      cambios.push('contraseña');
      if (u.id !== user.id) { u.cambiarClave = true; auth.cerrarSesiones(u.id); } // si el admin se la restablece a otro, debe cambiarla al entrar
      else delete u.cambiarClave;
    }
    guardar();
    if (cambios.length) log('Modificó usuario', `${u.usuario}: ${cambios.join(', ')}`);
    send(res, 200, auth.pub(u));
  });

  route('DELETE', '/api/usuarios/:id', 'admin', (req, res, { params, user, log }) => {
    if (params.id === user.id) return send(res, 400, { error: 'No puedes eliminar tu propio usuario' });
    const i = users.findIndex(x => x.id === params.id);
    if (i < 0) return send(res, 404, { error: 'Usuario no encontrado' });
    const [u] = users.splice(i, 1); guardar();
    auth.cerrarSesiones(u.id);
    log('Eliminó usuario', `${u.usuario} (${u.nombre})`);
    send(res, 200, { ok: true });
  });
};
