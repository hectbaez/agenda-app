// IP del cliente y comparación con reglas de bloqueo (IP exacta o rango IPv4 tipo 192.168.1.0/24).
const net = require('net');
const config = require('./config');

// Quita el prefijo ::ffff: y el puerto (Azure App Service envía "1.2.3.4:5678" en X-Forwarded-For)
const limpiar = a => String(a || '').trim().toLowerCase().replace(/^::ffff:/, '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^\[([^\]]+)\](:\d+)?$/, '$1');

function cliente(req) {
  if (config.proxy) { // se confía en la última IP: la que añadió nuestro proxy
    const x = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (x.length) return limpiar(x[x.length - 1]);
  }
  return limpiar(req.socket.remoteAddress);
}

const aNum = ip => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);

function normalizar(regla) { return limpiar(regla); }

function valida(regla) {
  if (net.isIP(regla)) return true;
  const m = /^(.+)\/(\d{1,2})$/.exec(regla);
  return !!m && net.isIPv4(m[1]) && +m[2] >= 8 && +m[2] <= 32; // mínimo /8 para no bloquear medio internet por error
}

function coincide(ip, regla) {
  if (ip === regla) return true;
  const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/.exec(regla);
  if (!m || !net.isIPv4(ip)) return false;
  const mask = (0xFFFFFFFF << (32 - +m[2])) >>> 0;
  return ((aNum(ip) & mask) >>> 0) === ((aNum(m[1]) & mask) >>> 0);
}

module.exports = { cliente, valida, coincide, normalizar };
