// Módulo Bloqueo de IP (solo administradores): lista de IPs o rangos IPv4 (192.168.1.0/24) sin acceso a la app.
const crypto = require('crypto');

module.exports = ({ route, send, json, ip, ipblock }) => {
  const { lista } = ipblock;

  route('GET', '/api/ips', 'admin', (req, res) => send(res, 200, { mia: ip.cliente(req), lista }));

  route('POST', '/api/ips', 'admin', async (req, res, { user, log }) => {
    const b = await json(req);
    const regla = ip.normalizar(b.ip);
    const motivo = String(b.motivo ?? '').trim().slice(0, 200);
    if (!ip.valida(regla)) return send(res, 400, { error: 'Escribe una IP válida (ej. 203.0.113.5) o un rango IPv4 (ej. 203.0.113.0/24, mínimo /8)' });
    if (ip.coincide(ip.cliente(req), regla)) return send(res, 400, { error: 'No puedes bloquear tu propia IP (' + ip.cliente(req) + '): te quedarías sin acceso' });
    if (lista.some(r => r.ip === regla)) return send(res, 400, { error: 'Esa IP ya está bloqueada' });
    const r = { id: crypto.randomUUID(), ip: regla, motivo, fecha: new Date().toISOString(), por: user.usuario };
    lista.push(r); ipblock.guardar();
    log('Bloqueó IP', regla + (motivo ? ` (${motivo})` : ''));
    send(res, 201, r);
  });

  route('DELETE', '/api/ips/:id', 'admin', (req, res, { params, log }) => {
    const i = lista.findIndex(r => r.id === params.id);
    if (i < 0) return send(res, 404, { error: 'Regla no encontrada' });
    const [r] = lista.splice(i, 1); ipblock.guardar();
    log('Desbloqueó IP', r.ip);
    send(res, 200, { ok: true });
  });
};
