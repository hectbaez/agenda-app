// Datos de prueba (datos-prueba.json). Solo se usan cuando el modo es 'prueba'.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const datos = config.modo === 'prueba'
  ? JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'datos-prueba.json'), 'utf8'))
  : null;

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

module.exports = {
  activo: !!datos,
  // Cuentas que se muestran en la pantalla de acceso para quien prueba
  cuentas: datos ? datos.usuarios.map(({ usuario, clave, rol }) => ({ usuario, clave, rol })) : [],
  usuarios: hash => datos ? datos.usuarios.map(u => ({ id: crypto.randomUUID(), nombre: u.nombre, usuario: u.usuario, rol: u.rol, clave: hash(u.clave) })) : [],
  // "dia" es un desplazamiento respecto a hoy (0 = hoy, 1 = mañana, -2 = hace dos días)
  eventos: () => datos ? datos.eventos.map(({ dia, ...e }) => {
    const d = new Date(); d.setDate(d.getDate() + dia);
    return { id: crypto.randomUUID(), hora: '', lugar: '', descripcion: '', ...e, fecha: ymd(d), archivos: [] };
  }) : [],
};
