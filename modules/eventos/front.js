// Vista de la Agenda: hoy, mañana y próximos eventos. Editores: crear/editar/adjuntar.
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const local = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const larga = s => local(s).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });

export default {
  async render(root, app) {
    const { api, el, esc, toast, esEditor, subir, urlArchivo } = app;
    let eventos = [];
    let mes = new Date(); mes.setDate(1);
    let sel = ymd(new Date());

    async function cargar() {
      eventos = await api('/api/eventos');
      pintar();
    }

    function tarjeta(e) {
      const n = e.archivos.length;
      const c = el(`<div class="ev"><div class="h">${esc(e.hora || '—')}</div>
        <div><div class="t">${esc(e.titulo)}</div><div class="s">${esc(e.lugar ? '📍 ' + e.lugar : '')}</div></div>
        ${n ? `<span class="clip">📎 ${n}</span>` : ''}</div>`);
      c.onclick = () => detalle(e.id);
      return c;
    }

    function pintar() {
      const hoy = new Date(), man = new Date(); man.setDate(hoy.getDate() + 1);
      const sh = ymd(hoy), sm = ymd(man);
      root.innerHTML = `<div class="bar"><h2>Mi agenda</h2>${esEditor ? '<button class="btn nuevo">＋ Nuevo evento</button>' : ''}</div>
        <div class="dos"><section class="dia"><h2>Hoy</h2><div class="fecha">${larga(sh)}</div><div class="c"></div></section>
        <section class="dia man"><h2>Mañana</h2><div class="fecha">${larga(sm)}</div><div class="c"></div></section></div>
        <div class="cal"></div><div class="dsel"></div>`;
      const [ch, cm] = root.querySelectorAll('.dia .c');
      for (const [caja, fecha, txt] of [[ch, sh, 'No tienes eventos hoy 🎉'], [cm, sm, 'No hay eventos mañana']]) {
        const l = eventos.filter(e => e.fecha === fecha);
        if (!l.length) caja.innerHTML = `<div class="vacio">${txt}</div>`;
        l.forEach(e => caja.append(tarjeta(e)));
      }
      root.querySelector('.nuevo')?.addEventListener('click', () => formulario());
      pintarCal();
    }

    // Calendario mensual (lunes a domingo). Si faltan menos de 7 días para
    // terminar el mes actual, se agrega la primera semana del mes siguiente.
    function pintarCal() {
      const caja = root.querySelector('.cal');
      const y = mes.getFullYear(), m = mes.getMonth(), hoy = new Date(), sh = ymd(hoy);
      const ultimo = new Date(y, m + 1, 0);
      const ini = new Date(y, m, 1); ini.setDate(1 - ((ini.getDay() + 6) % 7));
      const fin = new Date(ultimo);
      const finMes = y === hoy.getFullYear() && m === hoy.getMonth() && ultimo.getDate() - hoy.getDate() < 7;
      if (finMes) fin.setDate(fin.getDate() + 7);
      fin.setDate(fin.getDate() + 6 - ((fin.getDay() + 6) % 7));
      const porDia = {};
      for (const e of eventos) (porDia[e.fecha] ||= []).push(e);
      const titulo = mes.toLocaleDateString('es', { month: 'long', year: 'numeric' });
      let celdas = '';
      for (const d = new Date(ini); d <= fin; d.setDate(d.getDate() + 1)) {
        const s = ymd(d), l = porDia[s] || [];
        const cls = ['d', d.getMonth() !== m && 'out', s === sh && 'hoy', s === sel && 'sel'].filter(Boolean).join(' ');
        const etq = d.getDate() === 1 && d.getMonth() !== m ? d.toLocaleDateString('es', { day: 'numeric', month: 'short' }) : d.getDate();
        celdas += `<button class="${cls}" data-f="${s}"><span class="n">${etq}</span>` +
          l.slice(0, 2).map(e => `<span class="chip">${esc(e.hora ? e.hora + ' ' : '')}${esc(e.titulo)}</span>`).join('') +
          (l.length > 2 ? `<span class="mas">+${l.length - 2} más</span>` : '') +
          (l.length ? `<span class="pts">${'●'.repeat(Math.min(l.length, 3))}</span>` : '') + '</button>';
      }
      caja.innerHTML = `<div class="calh"><h3>${esc(titulo)}</h3><div>
        <button class="btn sec sm" data-n="-1" aria-label="Mes anterior">◀</button>
        <button class="btn sec sm" data-n="0">Hoy</button>
        <button class="btn sec sm" data-n="1" aria-label="Mes siguiente">▶</button></div></div>
        ${finMes ? '<div class="aviso">El mes está por terminar: abajo se muestra también la primera semana del mes siguiente.</div>' : ''}
        <div class="sem">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(x => `<span>${x}</span>`).join('')}</div>
        <div class="grid">${celdas}</div>`;
      caja.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
        const n = +b.dataset.n;
        mes = n === 0 ? new Date(hoy.getFullYear(), hoy.getMonth(), 1) : new Date(y, m + n, 1);
        pintarCal();
      });
      caja.querySelectorAll('.d').forEach(b => b.onclick = () => { sel = b.dataset.f; pintarCal(); pintarDia(); });
      pintarDia();
    }

    function pintarDia() {
      const caja = root.querySelector('.dsel');
      const l = eventos.filter(e => e.fecha === sel);
      caja.innerHTML = `<div class="bar" style="margin:18px 0 6px"><h3 class="sec-t" style="margin:0">${larga(sel)}</h3>
        ${esEditor ? '<button class="btn sm agr">＋ Agregar este día</button>' : ''}</div>`;
      if (!l.length) caja.append(el('<div class="vacio">Sin eventos este día</div>'));
      l.forEach(e => caja.append(tarjeta(e)));
      caja.querySelector('.agr')?.addEventListener('click', () => formulario(null, sel));
    }

    function ventana(html) {
      const m = el(`<div class="modal"><div class="box">${html}</div></div>`);
      m.onclick = e => { if (e.target === m) m.remove(); };
      document.body.append(m);
      return m;
    }

    function detalle(id) {
      const e = eventos.find(x => x.id === id); if (!e) return;
      const m = ventana(`<div class="det"><h2>${esc(e.titulo)}</h2>
        <p>📅 <b>${larga(e.fecha)}</b>${e.hora ? ' · 🕐 ' + esc(e.hora) : ''}</p>
        ${e.lugar ? `<p>📍 ${esc(e.lugar)}</p>` : ''}${e.descripcion ? `<p>${esc(e.descripcion)}</p>` : ''}
        <label>Archivos adjuntos</label><div class="adj"></div>
        ${esEditor ? `<div style="margin-top:12px"><label class="btn sec sm" style="display:inline-block;cursor:pointer;margin:0">
          📎 Adjuntar PDF o imagen<input type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp" multiple hidden></label></div>` : ''}
        <div class="acciones">${esEditor ? '<button class="btn red sm del">Eliminar</button><button class="btn sec ed">Editar</button>' : ''}
        <button class="btn cerrar">Cerrar</button></div></div>`);
      const adj = m.querySelector('.adj');
      if (!e.archivos.length) adj.innerHTML = '<span class="vacio">Sin archivos</span>';
      for (const a of e.archivos) {
        const img = a.mime.startsWith('image/');
        const c = el(`<div class="a"><a href="${esc(urlArchivo(a.id))}" target="_blank" rel="noopener">
          ${img ? `<img src="${esc(urlArchivo(a.id))}" alt="">` : '<div class="pdf">📄</div>'}${esc(a.nombre)}</a>
          ${esEditor ? '<button class="x" title="Quitar">×</button>' : ''}</div>`);
        c.querySelector('.x')?.addEventListener('click', async () => {
          if (!confirm('¿Quitar este archivo?')) return;
          await api(`/api/eventos/${e.id}/archivos/${a.id}`, { method: 'DELETE' });
          m.remove(); await cargar(); detalle(id);
        });
        adj.append(c);
      }
      m.querySelector('.cerrar').onclick = () => m.remove();
      m.querySelector('.ed')?.addEventListener('click', () => { m.remove(); formulario(e); });
      m.querySelector('.del')?.addEventListener('click', async () => {
        if (!confirm(`¿Eliminar "${e.titulo}" y sus archivos? No se puede deshacer.`)) return;
        await api('/api/eventos/' + e.id, { method: 'DELETE' });
        m.remove(); toast('Evento eliminado'); cargar();
      });
      m.querySelector('input[type=file]')?.addEventListener('change', async ev => {
        for (const f of ev.target.files) {
          try {
            await subir(`/api/eventos/${e.id}/archivos`, f);
            toast('Archivo adjuntado');
          } catch (er) { toast(f.name + ': ' + er.message); }
        }
        m.remove(); await cargar(); detalle(id);
      });
    }

    function formulario(e = null, fecha = null) {
      const m = ventana(`<form><h2>${e ? 'Editar evento' : 'Nuevo evento'}</h2>
        <label>¿Qué es? *<input type="text" name="titulo" required maxlength="200" value="${esc(e?.titulo)}"></label>
        <div class="fila"><label>Fecha *<input type="date" name="fecha" required value="${esc(e?.fecha || fecha || ymd(new Date()))}"></label>
        <label>Hora<input type="time" name="hora" value="${esc(e?.hora)}"></label></div>
        <label>Lugar<input type="text" name="lugar" maxlength="200" value="${esc(e?.lugar)}"></label>
        <label>Notas<textarea name="descripcion" maxlength="5000">${esc(e?.descripcion)}</textarea></label>
        ${e ? '' : `<label>Adjuntar PDF o imagen (opcional)<input type="file" name="f" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp" multiple></label>`}
        <div class="err"></div>
        <div class="acciones"><button type="button" class="btn sec can">Cancelar</button><button class="btn">Guardar</button></div></form>`);
      const f = m.querySelector('form');
      f.querySelector('.can').onclick = () => m.remove();
      f.onsubmit = async ev => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(f));
        try {
          const g = e ? await api('/api/eventos/' + e.id, { method: 'PUT', json: d }) : await api('/api/eventos', { method: 'POST', json: d });
          const msgs = [];
          for (const file of f.f?.files || []) {
            try { await subir(`/api/eventos/${g.id}/archivos`, file); }
            catch (er) { msgs.push(file.name + ': ' + er.message); }
          }
          m.remove(); toast(msgs.length ? 'Guardado, pero: ' + msgs.join('; ') : 'Evento guardado ✔'); cargar();
        } catch (er) { f.querySelector('.err').textContent = er.message; }
      };
      f.titulo.focus();
    }

    await cargar();
  },
};
