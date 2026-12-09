// Almacén JSON muy simple: una colección = un archivo en /data
const fs = require('fs');
const path = require('path');

const config = require('./config');

// En modo prueba los datos viven aparte (data-prueba/) para no mezclarlos con producción
const DATA = path.join(__dirname, '..', config.modo === 'prueba' ? 'data-prueba' : 'data');
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });

const cache = {};

function collection(name, defaults = []) {
  const file = path.join(DATA, name + '.json');
  if (!cache[name]) {
    try { cache[name] = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { cache[name] = defaults; save(name); }
  }
  return cache[name];
}

function save(name) {
  const file = path.join(DATA, name + '.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache[name], null, 2));
  fs.renameSync(tmp, file); // escritura atómica
}

module.exports = { collection, save, DATA, UPLOADS: path.join(DATA, 'uploads') };
