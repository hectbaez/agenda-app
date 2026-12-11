// Módulo Agenda: eventos + archivos adjuntos (PDF / imagen). Todo queda en la bitácora.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TIPOS = { // extensión -> [mime, firma de archivo]
  '.pdf': ['application/pdf', b => b.subarray(0, 4).toString() === '%PDF'],
  '.png': ['image/png', b => b.subarray(1, 4).toString() === 'PNG'],
  '.jpg': ['image/jpeg', b => b[0] === 0xff && b[1] === 0xd8],
  '.jpeg': ['image/jpeg', b => b[0] === 0xff && b[1] === 0xd8],
  '.gif': ['image/gif', b => b.subarray(0, 3).toString() === 'GIF'],
  '.webp': ['image/webp', b => b.subarray(8, 12).toString() === 'WEBP'],
};
const MAX_MB = 15;

module.exports = ({ route, send, json, raw, store }) => {
  const eventos = store.collection('eventos', require('../../core/seed').eventos()); // modo prueba: datos-prueba.json
  const guardar = () => store.save('eventos');
  const find = id => eventos.find(e => e.id === id);
  const txt = (v, max) => String(v ?? '').trim().slice(0, max);
  const resumen = e => `"${e.titulo}" (${e.fecha}${e.hora ? ' ' + e.hora : ''})`;
  // Estado del evento: "activo" (por omisión; los eventos anteriores no lo traen), "cancelado" o "pospuesto".
  // Cancelado/pospuesto = solo lectura (histórico) y sin alarmas; solo se puede cambiar su estado o eliminarlo.
  const ESTADOS = ['activo', 'cancelado', 'pospuesto'];
  const estadoDe = e => ESTADOS.includes(e.estado) ? e.estado : 'activo';
  const SOLO_LECTURA = ev => ({ error: `El evento está ${estadoDe(ev)}: es de solo lectura. Reactívalo para modificarlo.` });

  function limpiar(b) {
    const e = {
      titulo: txt(b.titulo, 200),
      fecha: txt(b.fecha, 10),
      hora: txt(b.hora, 5),
      lugar: txt(b.lugar, 200),
      descripcion: txt(b.descripcion, 5000),
    };
    if (!e.titulo) return { error: 'El título es obligatorio' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) return { error: 'La fecha no es válida' };
    if (e.hora && !/^\d{2}:\d{2}$/.test(e.hora)) return { error: 'La hora no es válida' };
    return { e };
  }

  route('GET', '/api/eventos', 'any', (req, res, { log, query }) => {
    if (!query.get('auto')) log('Consultó la agenda'); // auto=1: refresco automático de las alarmas, no se anota en la bitácora
    send(res, 200, [...eventos].sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || ''))));
  });

  route('POST', '/api/eventos', 'editor', async (req, res, { log }) => {
    const { e, error } = limpiar(await json(req));
    if (error) return send(res, 400, { error });
    const nuevo = { id: crypto.randomUUID(), ...e, estado: 'activo', archivos: [] };
    eventos.push(nuevo); guardar();
    log('Creó evento', resumen(nuevo));
    send(res, 201, nuevo);
  });

  route('PUT', '/api/eventos/:id', 'editor', async (req, res, { params, log }) => {
    const ev = find(params.id);
    if (!ev) return send(res, 404, { error: 'Evento no encontrado' });
    if (estadoDe(ev) !== 'activo') return send(res, 409, SOLO_LECTURA(ev));
    const { e, error } = limpiar(await json(req));
    if (error) return send(res, 400, { error });
    const antes = { ...ev };
    Object.assign(ev, e); guardar();
    const dif = Object.keys(e).filter(k => antes[k] !== e[k])
      .map(k => `${k}: "${String(antes[k]).slice(0, 60)}" → "${String(e[k]).slice(0, 60)}"`);
    log('Editó evento', resumen(antes) + (dif.length ? ' | ' + dif.join('; ') : ' | sin cambios'));
    send(res, 200, ev);
  });

  // Cambiar el estado (activo / cancelado / pospuesto). Es lo único que se puede hacer sobre un evento cancelado o pospuesto.
  route('PUT', '/api/eventos/:id/estado', 'editor', async (req, res, { params, log }) => {
    const ev = find(params.id);
    if (!ev) return send(res, 404, { error: 'Evento no encontrado' });
    const nuevo = String((await json(req)).estado || '');
    if (!ESTADOS.includes(nuevo)) return send(res, 400, { error: 'Estado no válido' });
    const antes = estadoDe(ev);
    if (antes !== nuevo) {
      ev.estado = nuevo; guardar();
      log('Cambió estado de evento', `${resumen(ev)} | estado: "${antes}" → "${nuevo}"`);
    }
    send(res, 200, ev);
  });

  route('DELETE', '/api/eventos/:id', 'editor', (req, res, { params, log }) => {
    const i = eventos.findIndex(e => e.id === params.id);
    if (i < 0) return send(res, 404, { error: 'Evento no encontrado' });
    const borrado = eventos[i];
    for (const a of borrado.archivos) store.borrarArchivo(a.id);
    eventos.splice(i, 1); guardar();
    log('Eliminó evento', `${resumen(borrado)} con ${borrado.archivos.length} archivo(s)`);
    send(res, 200, { ok: true });
  });

  // Subir adjunto: cuerpo = bytes del archivo; nombre en cabecera X-Filename
  route('POST', '/api/eventos/:id/archivos', 'editor', async (req, res, { params, log }) => {
    const ev = find(params.id);
    if (!ev) return send(res, 404, { error: 'Evento no encontrado' });
    if (estadoDe(ev) !== 'activo') return send(res, 409, SOLO_LECTURA(ev));
    const nombre = path.basename(decodeURIComponent(req.headers['x-filename'] || 'archivo')).slice(0, 120);
    const ext = path.extname(nombre).toLowerCase();
    const tipo = TIPOS[ext];
    if (!tipo) return send(res, 400, { error: 'Solo se permiten PDF e imágenes (png, jpg, gif, webp)' });
    const data = await raw(req, MAX_MB * 1024 * 1024);
    if (!data.length || !tipo[1](data)) return send(res, 400, { error: 'El archivo no parece ser un ' + ext.slice(1).toUpperCase() + ' válido' });
    const id = crypto.randomUUID() + ext;
    await store.guardarArchivo(id, data);
    const a = { id, nombre, mime: tipo[0] };
    ev.archivos.push(a); guardar();
    log('Adjuntó archivo', `${nombre} → ${resumen(ev)}`);
    send(res, 201, a);
  });

  route('DELETE', '/api/eventos/:id/archivos/:aid', 'editor', (req, res, { params, log }) => {
    const ev = find(params.id);
    const i = ev ? ev.archivos.findIndex(a => a.id === params.aid) : -1;
    if (i < 0) return send(res, 404, { error: 'Archivo no encontrado' });
    if (estadoDe(ev) !== 'activo') return send(res, 409, SOLO_LECTURA(ev));
    store.borrarArchivo(params.aid);
    const [quitado] = ev.archivos.splice(i, 1); guardar();
    log('Quitó archivo', `${quitado.nombre} de ${resumen(ev)}`);
    send(res, 200, { ok: true });
  });

  // Ver / descargar adjunto (cualquier usuario con sesión)
  route('GET', '/api/archivos/:aid', 'any', async (req, res, { params, log }) => {
    let a, dueno;
    for (const e of eventos) { const x = e.archivos.find(y => y.id === params.aid); if (x) { a = x; dueno = e; } }
    if (!a) return send(res, 404, { error: 'Archivo no encontrado' });
    const data = await store.leerArchivo(a.id);
    if (!data) return send(res, 404, { error: 'Archivo no encontrado' });
    log('Vio archivo', `${a.nombre} (${resumen(dueno)})`);
    send(res, 200, data, {
      'Content-Type': a.mime,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    });
  });
};
