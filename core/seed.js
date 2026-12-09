// Datos de prueba (datos-prueba.json). Solo se usan cuando el modo es 'prueba'.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const datos = config.modo === 'prueba' && !require('./store').usaSQL // los datos de prueba solo se siembran en modo archivos
  ? JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'datos-prueba.json'), 'utf8'))
  : null;

// Si cambia "version" en datos-prueba.json, se borra TODO data-prueba/ y se vuelve a sembrar (nunca toca data/)
if (datos) {
  const store = require('./store');
  const vf = path.join(store.DATA, 'seed-version.txt');
  let actual = '';
  try { actual = fs.readFileSync(vf, 'utf8').trim(); } catch {}
  if (actual !== String(datos.version || '')) {
    for (const f of fs.readdirSync(store.DATA)) fs.rmSync(path.join(store.DATA, f), { recursive: true, force: true });
    fs.mkdirSync(path.join(store.DATA, 'uploads'), { recursive: true });
    fs.writeFileSync(vf, String(datos.version || ''));
  }
}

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
