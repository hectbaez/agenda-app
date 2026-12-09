// Bitácora: archivo de solo agregar (data/bitacora.jsonl), una línea JSON por acción.
// No existe ninguna ruta para editar ni borrar registros.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const ip = require('./ip');

const FILE = path.join(store.DATA, 'bitacora.jsonl');

function log(user, req, accion, detalle = '') {
  const e = {
    t: new Date().toISOString(),
    usuario: user?.usuario || '-',
    nombre: user?.nombre || '',
    rol: user?.rol || '',
    ip: req ? ip.cliente(req) : '',
    accion,
    detalle: String(detalle).slice(0, 500),
  };
  if (store.usaSQL) return store.bitacoraAdd(e); // SQL Server: tabla dbo.bitacora
  try { fs.appendFileSync(FILE, JSON.stringify(e) + '\n'); } catch (err) { console.error('Bitácora:', err.message); }
}

function leer() {
  if (store.usaSQL) return store.bitacoraMem;
  let txt = '';
  try { txt = fs.readFileSync(FILE, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of txt.split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch {} }
  return out;
}

module.exports = { log, leer };
