// Lista de IPs bloqueadas (data/ips-bloqueadas.json). El servidor la consulta en cada petición.
// Si un administrador se bloquea por error, basta editar ese archivo y reiniciar.
const store = require('./store');
const ip = require('./ip');

const lista = store.collection('ips-bloqueadas', []);

module.exports = {
  lista,
  guardar: () => store.save('ips-bloqueadas'),
  bloqueada: addr => lista.find(r => ip.coincide(addr, r.ip)),
};
