// Vista de Bitácora (solo administradores): registro de todo lo que hacen los usuarios.
export default {
  async render(root, app) {
    const { api, el, esc, PERFILES } = app;
    const filtro = { q: '', usuario: '', desde: '', hasta: '', pagina: 1 };

    // Fechas locales -> ISO (inicio y fin del día)
    const inicio = s => s ? new Date(s + 'T00:00:00').toISOString() : '';
    const fin = s => s ? new Date(s + 'T23:59:59.999').toISOString() : '';

    root.innerHTML = `<div class="bar"><h2>Bitácora de actividad</h2></div>
      <form class="filtros">
        <label>Buscar<input type="text" name="q" placeholder="Acción, detalle…"></label>
        <label>Usuario<select name="usuario"><option value="">Todos</option></select></label>
        <label>Desde<input type="date" name="desde"></label>
        <label>Hasta<input type="date" name="hasta"></label>
        <button class="btn">Filtrar</button><button type="button" class="btn sec lim">Limpiar</button>
      </form><div class="res"></div>`;
    const form = root.querySelector('form'), res = root.querySelector('.res');

    async function cargar() {
      const p = new URLSearchParams({ q: filtro.q, usuario: filtro.usuario, desde: inicio(filtro.desde), hasta: fin(filtro.hasta), pagina: filtro.pagina });
      const d = await api('/api/bitacora?' + p);
      const sel = form.usuario;
      if (sel.options.length - 1 !== d.usuarios.length) {
        sel.innerHTML = '<option value="">Todos</option>' + d.usuarios.map(u => `<option${u === filtro.usuario ? ' selected' : ''}>${esc(u)}</option>`).join('');
      }
      const filas = d.items.map(e => {
        const fecha = new Date(e.t).toLocaleString('es', { dateStyle: 'short', timeStyle: 'medium' });
        const mal = /fallido|denegado|acceso bloqueado/i.test(e.accion);
        return `<tr><td class="f">${esc(fecha)}</td><td>${esc(e.usuario)}${e.nombre ? `<br><small>${esc(e.nombre)}${e.rol ? ' · ' + esc(PERFILES[e.rol] || e.rol) : ''}</small>` : ''}</td>
          <td class="acc${mal ? ' mal' : ''}">${esc(e.accion)}</td><td>${esc(e.detalle)}</td><td class="f">${esc(e.ip)}${e.ip ? ` <button class="blk" data-ip="${esc(e.ip)}" title="Bloquear esta IP">🚫</button>` : ""}</td></tr>`;
      }).join('');
      res.innerHTML = `<div class="tabla"><table><thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Acción</th><th>Detalle</th><th>IP</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="5" class="vacio">No hay registros con ese filtro</td></tr>'}</tbody></table></div>
        <div class="pag"><button class="btn sec sm ant"${d.pagina <= 1 ? ' disabled' : ''}>◀ Anterior</button>
        <span>Página ${d.pagina} de ${d.paginas} · ${d.total} registro(s)</span>
        <button class="btn sec sm sig"${d.pagina >= d.paginas ? ' disabled' : ''}>Siguiente ▶</button></div>`;
      res.querySelectorAll('.blk').forEach(x => x.onclick = async () => {
        if (!confirm('¿Bloquear la IP ' + x.dataset.ip + '? No podrá usar la app.')) return;
        try { await api('/api/ips', { method: 'POST', json: { ip: x.dataset.ip, motivo: 'Bloqueada desde la bitácora' } }); app.toast('IP bloqueada'); }
        catch (er) { app.toast(er.message); }
      });
      res.querySelector('.ant').onclick = () => { filtro.pagina = d.pagina - 1; cargar(); };
      res.querySelector('.sig').onclick = () => { filtro.pagina = d.pagina + 1; cargar(); };
    }

    form.onsubmit = e => { e.preventDefault(); Object.assign(filtro, Object.fromEntries(new FormData(form)), { pagina: 1 }); cargar(); };
    root.querySelector('.lim').onclick = () => { form.reset(); Object.assign(filtro, { q: '', usuario: '', desde: '', hasta: '', pagina: 1 }); cargar(); };
    await cargar();
  },
};
