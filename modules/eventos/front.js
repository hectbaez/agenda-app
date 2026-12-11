// Vista de la Agenda: hoy, mañana y próximos eventos. Editores: crear/editar/adjuntar.
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const local = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const larga = s => local(s).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });

// Celulares y tabletas: se ofrece el botón de cámara (el sistema pide el permiso al abrirla)
const movil = matchMedia('(pointer: coarse)').matches || /android|iphone|ipad|ipod/i.test(navigator.userAgent);

// Las fotos de la cámara pesan varios MB: se reducen a 1600 px (JPEG) antes de subirlas
async function comprimir(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) return file;
    const n = new Date(), p = x => String(x).padStart(2, '0');
    return new File([blob], `foto-${n.getFullYear()}${p(n.getMonth() + 1)}${p(n.getDate())}-${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}${String(n.getMilliseconds()).padStart(3, '0')}.jpg`, { type: 'image/jpeg' });
  } catch { return file; }
}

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

    // Estado del evento: los cancelados y pospuestos quedan como histórico (solo lectura, sin alarma)
    const ESTADOS = { cancelado: '🚫 Cancelado', pospuesto: '⏸ Pospuesto' };
    const estadoDe = e => ESTADOS[e.estado] ? e.estado : 'activo';
    const etiqueta = e => estadoDe(e) === 'activo' ? '' : `<span class="est ${estadoDe(e)}">${ESTADOS[e.estado]}</span>`;

    function tarjeta(e) {
      const n = e.archivos.length;
      const c = el(`<div class="ev ${estadoDe(e)}"><div class="h">${esc(e.hora || '—')}</div>
        <div><div class="t">${esc(e.titulo)}</div>${etiqueta(e)}<div class="s">${esc(e.lugar ? '📍 ' + e.lugar : '')}</div></div>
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
        <div class="cal"></div>`;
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
          l.slice(0, 2).map(e => `<span class="chip ${estadoDe(e)}">${esc(e.hora ? e.hora + ' ' : '')}${esc(e.titulo)}</span>`).join('') +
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
      caja.querySelectorAll('.d').forEach(b => b.onclick = () => { sel = b.dataset.f; pintarCal(); popupDia(sel); });
    }

    // Ventana emergente con todo lo que hay en el día tocado
    function popupDia(fecha) {
      const l = eventos.filter(e => e.fecha === fecha).sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));
      const m = ventana(`<div class="pdia"><h2>${larga(fecha)}</h2>
        <div class="sub">${l.length ? l.length + (l.length === 1 ? ' evento' : ' eventos') : 'Sin eventos este día'}</div><div class="lista-dia"></div>
        <div class="acciones">${esEditor ? '<button class="btn agr">＋ Agregar evento este día</button>' : ''}<button class="btn sec cerrar">Cerrar</button></div></div>`);
      const caja = m.querySelector('.lista-dia');
      for (const e of l) {
        const n = e.archivos.length;
        const c = el(`<div class="ev pev ${estadoDe(e)}"><div class="h">${esc(e.hora || '—')}</div><div class="cuerpo">
          <div class="t">${esc(e.titulo)}</div>${etiqueta(e)}${e.lugar ? `<div class="s">📍 ${esc(e.lugar)}</div>` : ''}
          ${e.descripcion ? `<div class="s desc">${esc(e.descripcion)}</div>` : ''}
          ${n ? `<div class="s">📎 ${n} ${n === 1 ? 'archivo adjunto' : 'archivos adjuntos'}</div>` : ''}</div>
          <span class="ver-mas">Ver ›</span></div>`);
        c.onclick = () => { m.remove(); detalle(e.id); };
        caja.append(c);
      }
      m.querySelector('.cerrar').onclick = () => m.remove();
      m.querySelector('.agr')?.addEventListener('click', () => { m.remove(); formulario(null, fecha); });
    }

    function ventana(html) {
      const m = el(`<div class="modal"><div class="box">${html}</div></div>`);
      m.onclick = e => { if (e.target === m) m.remove(); };
      document.body.append(m);
      return m;
    }

    function detalle(id) {
      const e = eventos.find(x => x.id === id); if (!e) return;
      const activo = estadoDe(e) === 'activo'; // cancelado / pospuesto: solo lectura (histórico)
      const m = ventana(`<div class="det ${estadoDe(e)}"><h2>${esc(e.titulo)}</h2>
        ${activo ? '' : `<div class="est-aviso ${estadoDe(e)}"><b>${ESTADOS[e.estado]}</b> · solo lectura (histórico) y sin alarmas.</div>`}
        <p>📅 <b>${larga(e.fecha)}</b>${e.hora ? ' · 🕐 ' + esc(e.hora) : ''}</p>
        ${e.lugar ? `<p>📍 ${esc(e.lugar)}</p>` : ''}${e.descripcion ? `<p>${esc(e.descripcion)}</p>` : ''}
        <label>Archivos adjuntos</label><div class="adj"></div>
        ${esEditor && activo ? `<div style="margin-top:12px"><label class="btn sec sm" style="display:inline-block;cursor:pointer;margin:0">
          📎 Adjuntar PDF o imagen<input type="file" class="arch" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp" multiple hidden></label>
          ${movil ? `<label class="btn sec sm" style="display:inline-block;cursor:pointer;margin:0 0 0 8px">
          📷 Tomar foto<input type="file" class="cam" accept="image/*" capture="environment" hidden></label>` : ''}</div>` : ''}
        ${esEditor ? `<div class="estado-bt"><span>Estado:</span>${activo
          ? '<button class="btn sec sm est-can" data-e="cancelado">🚫 Cancelar evento</button><button class="btn sec sm est-pos" data-e="pospuesto">⏸ Posponer</button>'
          : '<button class="btn sec sm" data-e="activo">↩ Reactivar evento</button>'
            + (estadoDe(e) === 'cancelado' ? '<button class="btn sec sm" data-e="pospuesto">⏸ Marcar pospuesto</button>' : '<button class="btn sec sm" data-e="cancelado">🚫 Marcar cancelado</button>')}</div>` : ''}
        <div class="acciones">${esEditor ? '<button class="btn red sm del">Eliminar</button>' + (activo ? '<button class="btn sec ed">Editar</button>' : '') : ''}
        <button class="btn cerrar">Cerrar</button></div></div>`);
      for (const b of m.querySelectorAll('[data-e]')) b.onclick = async () => {
        const nuevo = b.dataset.e;
        if (nuevo !== 'activo' && !confirm(`¿Marcar "${e.titulo}" como ${nuevo}? Quedará de solo lectura y sin alarmas (puedes reactivarlo después).`)) return;
        try {
          await api(`/api/eventos/${e.id}/estado`, { method: 'PUT', json: { estado: nuevo } });
          m.remove(); toast(nuevo === 'activo' ? 'Evento reactivado' : 'Evento ' + nuevo); await cargar(); detalle(id);
        } catch (er) { toast(er.message); }
      };
      const adj = m.querySelector('.adj');
      if (!e.archivos.length) adj.innerHTML = '<span class="vacio">Sin archivos</span>';
      for (const [n, a] of e.archivos.entries()) {
        const img = a.mime.startsWith('image/');
        const c = el(`<div class="a"><a data-arch="${esc(a.id)}" href="${esc(urlArchivo(a.id))}" target="_blank" rel="noopener">
          ${img ? `<img data-arch="${esc(a.id)}" src="${esc(urlArchivo(a.id))}" alt="">` : '<div class="pdf">📄</div>'}${esc(a.nombre)}</a>
          ${esEditor && activo ? '<button class="x" title="Quitar">×</button>' : ''}</div>`);
        // Se ve dentro de la app (visor con «Volver»); el enlace queda como respaldo si el visor no existiera
        if (app.verArchivos) c.querySelector('a').addEventListener('click', ev => { ev.preventDefault(); app.verArchivos(e.archivos, n); });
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
      for (const inp of m.querySelectorAll('input[type=file]')) inp.addEventListener('change', async ev => {
        const camara = inp.classList.contains('cam');
        for (let f of [...ev.target.files]) {
          try {
            if (camara) f = await comprimir(f);
            await subir(`/api/eventos/${e.id}/archivos`, f);
            toast(camara ? 'Foto adjuntada' : 'Archivo adjuntado');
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
        ${e ? '' : `<label>Adjuntar PDF o imagen (opcional)<input type="file" name="f" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp" multiple></label>
        ${movil ? `<div class="camfila"><label class="btn sec sm" style="cursor:pointer;margin:0">📷 Tomar foto
          <input type="file" class="cam" accept="image/*" capture="environment" hidden></label><span class="fotos"></span></div>` : ''}`}
        <div class="err"></div>
        <div class="acciones"><button type="button" class="btn sec can">Cancelar</button><button class="btn">Guardar</button></div></form>`);
      const f = m.querySelector('form');
      f.querySelector('.can').onclick = () => m.remove();
      const fotos = []; // fotos tomadas con la cámara, pendientes de guardar con el evento
      const lf = f.querySelector('.fotos');
      f.querySelector('.cam')?.addEventListener('change', async ev => {
        for (const x of [...ev.target.files]) fotos.push(await comprimir(x));
        ev.target.value = '';
        lf.innerHTML = '';
        fotos.forEach((x, i) => {
          const c = el(`<span class="foto-chip">📷 ${i + 1} <button type="button" aria-label="Quitar foto">×</button></span>`);
          c.querySelector('button').onclick = () => { fotos.splice(i, 1); ev.target.dispatchEvent(new Event('change')); };
          lf.append(c);
        });
      });
      f.onsubmit = async ev => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(f));
        try {
          const g = e ? await api('/api/eventos/' + e.id, { method: 'PUT', json: d }) : await api('/api/eventos', { method: 'POST', json: d });
          const msgs = [];
          for (const file of [...(f.f?.files || []), ...fotos]) {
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
