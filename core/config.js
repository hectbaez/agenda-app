// Modo de funcionamiento: 'produccion' (carpeta data/) o 'prueba' (carpeta data-prueba/ con datos de datos-prueba.json).
// Se define en config.json o con la variable de entorno AGENDA_MODO=prueba.
const fs = require('fs');
const path = require('path');

let cfg = { modo: 'produccion' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8')) }; } catch {}
if (process.env.AGENDA_MODO) cfg.modo = process.env.AGENDA_MODO;
cfg.modo = cfg.modo === 'prueba' ? 'prueba' : 'produccion';

module.exports = cfg;
