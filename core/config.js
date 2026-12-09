// Modo de funcionamiento: 'produccion' (carpeta data/) o 'prueba' (carpeta data-prueba/ con datos de datos-prueba.json).
// Se define en config.json o con la variable de entorno AGENDA_MODO=prueba.
const fs = require('fs');
const path = require('path');

let cfg = { modo: 'produccion' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8')) }; } catch {}
if (process.env.AGENDA_MODO) cfg.modo = process.env.AGENDA_MODO;
cfg.modo = cfg.modo === 'prueba' ? 'prueba' : 'produccion';
// "proxy": true solo si la app está detrás de un proxy propio (Caddy, Nginx…) que añade X-Forwarded-For.
// Si no hay proxy debe quedar en false, o cualquiera podría falsear su IP con esa cabecera.
cfg.proxy = process.env.AGENDA_PROXY ? process.env.AGENDA_PROXY === '1' : cfg.proxy === true;

module.exports = cfg;
