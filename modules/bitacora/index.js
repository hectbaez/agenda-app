// Módulo Bitácora (solo administradores): consulta del registro de actividad. Solo lectura.
const PAGINA = 50;

module.exports = ({ route, send, audit }) => {
  route('GET', '/api/bitacora', 'admin', (req, res, { query }) => {
    const q = (query.get('q') || '').toLowerCase();
    const usuario = query.get('usuario') || '';
    const desde = query.get('desde') || '', hasta = query.get('hasta') || '';
    const todo = audit.leer();
    const usuarios = [...new Set(todo.map(e => e.usuario))].sort();
    const f = todo.filter(e =>
      (!usuario || e.usuario === usuario) &&
      (!desde || e.t >= desde) && (!hasta || e.t <= hasta) &&
      (!q || (e.accion + ' ' + e.detalle + ' ' + e.usuario + ' ' + e.nombre).toLowerCase().includes(q))
    ).reverse(); // más reciente primero
    const paginas = Math.max(1, Math.ceil(f.length / PAGINA));
    const pagina = Math.min(Math.max(parseInt(query.get('pagina')) || 1, 1), paginas);
    send(res, 200, { total: f.length, pagina, paginas, usuarios, items: f.slice((pagina - 1) * PAGINA, pagina * PAGINA) });
  });
};
