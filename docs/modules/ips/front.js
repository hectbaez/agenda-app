// Vista de Bloqueo de IP (solo administradores)
export default {
  async render(root, app) {
    const { api, el, esc, toast } = app;

    async function pintar() {
      const d = await api('/api/ips');
      root.innerHTML = `<div class="bar"><h2>Bloqueo de IP</h2></div>
        <div class="leyenda">Las IPs de esta lista no pueden abrir la app (ni la pantalla de acceso). Tu IP actual es <b>${esc(d.mia)}</b>; no puedes bloquearla.
          ${app.estatico ? '<br><b>Versión de pruebas web:</b> aquí el bloqueo es solo una simulación, no impide el acceso.' : ''}</div>
        <div class="tabla"><table><thead><tr><th>IP / rango</th><th>Motivo</th><th>Desde</th><th>Por</th><th></th></tr></thead><tbody></tbody></table></div>
        <h3 class="sec-t">Bloquear una IP</h3>
        <form class="lista" style="padding:14px"><div class="fila">
          <label>IP o rango IPv4<input type="text" name="ip" required placeholder="203.0.113.5  o  203.0.113.0/24" autocomplete="off" spellcheck="false"></label>
          <label>Motivo (opcional)<input type="text" name="motivo" maxlength="200" autocomplete="off"></label></div>
          <div class="err"></div><div class="acciones"><button class="btn red">Bloquear</button></div></form>`;
      const tb = root.querySelector('tbody');
      if (!d.lista.length) tb.innerHTML = '<tr><td colspan="5" class="vacio">No hay IPs bloqueadas</td></tr>';
      for (const r of d.lista) {
        const f = el(`<tr><td><b>${esc(r.ip)}</b></td><td>${esc(r.motivo)}</td>
          <td class="f">${esc(new Date(r.fecha).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(r.por)}</td>
          <td><button class="btn sec sm">Desbloquear</button></td></tr>`);
        f.querySelector('button').onclick = async () => {
          if (!confirm(`¿Desbloquear ${r.ip}?`)) return;
          try { await api('/api/ips/' + r.id, { method: 'DELETE' }); toast('IP desbloqueada'); pintar(); } catch (e) { toast(e.message); }
        };
        tb.append(f);
      }
      const form = root.querySelector('form');
      form.onsubmit = async e => {
        e.preventDefault();
        if (!confirm(`¿Bloquear ${form.ip.value.trim()}? No podrá usar la app.`)) return;
        try { await api('/api/ips', { method: 'POST', json: Object.fromEntries(new FormData(form)) }); toast('IP bloqueada'); pintar(); }
        catch (er) { form.querySelector('.err').textContent = er.message; }
      };
    }
    await pintar();
  },
};
