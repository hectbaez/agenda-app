// Vista de Usuarios (solo administradores): crear usuarios y asignarles perfil.
export default {
  async render(root, app) {
    const { api, el, esc, toast, PERFILES } = app;
    const opciones = sel => Object.entries(PERFILES).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v}</option>`).join('');

    async function pintar() {
      const us = await api('/api/usuarios');
      root.innerHTML = `<div class="bar"><h2>Usuarios</h2></div>
        <div class="leyenda"><b>Administrador:</b> todo, incluye usuarios y bitácora · <b>Editor:</b> registra y edita eventos · <b>Solo lectura:</b> únicamente ve los eventos</div>
        <div class="lista"></div>
        <h3 class="sec-t">Crear usuario</h3>
        <form class="lista" style="padding:14px"><div class="fila">
          <label>Nombre completo<input type="text" name="nombre" required maxlength="60"></label>
          <label>Usuario (para entrar)<input type="text" name="usuario" required minlength="3" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false"></label></div>
          <div class="fila"><label>Contraseña (mín. 3)<input type="text" name="clave" required minlength="3" autocomplete="off"></label>
          <label>Perfil<select name="rol">${opciones('lector')}</select></label></div>
          <div class="err"></div><div class="acciones"><button class="btn">Crear usuario</button></div></form>`;
      const caja = root.querySelector('.lista');
      for (const u of us) {
        const yo = u.id === app.user.id;
        const f = el(`<div class="fila-u"><b>${esc(u.nombre)}${yo ? ' (tú)' : ''}<small>Usuario: ${esc(u.usuario)}</small></b>
          <select class="rol" aria-label="Perfil de ${esc(u.nombre)}">${opciones(u.rol)}</select>
          <button class="btn sec sm clv">Cambiar contraseña</button>${yo ? '' : '<button class="btn red sm del">Eliminar</button>'}</div>`);
        f.querySelector('.rol').onchange = async e => {
          try { await api('/api/usuarios/' + u.id, { method: 'PUT', json: { rol: e.target.value } }); toast('Perfil actualizado'); }
          catch (er) { toast(er.message); }
          pintar();
        };
        f.querySelector('.clv').onclick = async () => {
          const clave = prompt(`Nueva contraseña para ${u.usuario} (mínimo 3 caracteres):`);
          if (!clave) return;
          try { await api('/api/usuarios/' + u.id, { method: 'PUT', json: { clave } }); toast('Contraseña actualizada'); } catch (er) { toast(er.message); }
        };
        f.querySelector('.del')?.addEventListener('click', async () => {
          if (!confirm(`¿Eliminar al usuario ${u.usuario}? Ya no podrá entrar.`)) return;
          try { await api('/api/usuarios/' + u.id, { method: 'DELETE' }); pintar(); } catch (er) { toast(er.message); }
        });
        caja.append(f);
      }
      const form = root.querySelector('form');
      form.onsubmit = async e => {
        e.preventDefault();
        try { await api('/api/usuarios', { method: 'POST', json: Object.fromEntries(new FormData(form)) }); toast('Usuario creado ✔'); pintar(); }
        catch (er) { form.querySelector('.err').textContent = er.message; }
      };
    }
    await pintar();
  },
};
