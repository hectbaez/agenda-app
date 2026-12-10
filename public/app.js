// Núcleo del frontend: login, barra de pestañas y carga dinámica de módulos.
// Un módulo (modules/<id>/front.js) exporta: export default { render(contenedor, app) }
// Funciona con el servidor real o, en modo prueba estático (GitHub Pages), con mock-api.js.
// Las rutas son relativas (sin "/" inicial) para que funcione también bajo /nombre-del-repo/.
import { crearAlarmas } from './alarmas.js';
import { crearVisor } from './visor.js';
const $app = document.getElementById('app');
let alarmas = null; // alarmas de eventos (se crea al iniciar sesión)

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}

// ---- Configuración y modo (producción / prueba) ------------------------
const cfg = await fetch('config.json').then(r => r.json()).catch(() => ({ modo: 'produccion', estatico: false, cuentas: [] }));
let mock = null;
if (cfg.estatico) {
  const [{ crearMock }, semilla, modulos] = await Promise.all([
    import('./mock-api.js'),
    fetch('datos-prueba.json').then(r => r.json()),
    fetch('modules/index.json').then(r => r.json()),
  ]);
  mock = crearMock(semilla, modulos, cfg.almacen); // cfg.almacen: datos compartidos en un .json de GitHub
}

export async function api(url, opts = {}) {
  url = url.replace(/^\//, '');
  let d;
  try {
    if (mock) d = await mock.api(url, opts);
    else {
      const o = { method: 'GET', headers: {}, ...opts };
      o.headers['X-Requested-With'] = 'agenda';
      if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers['Content-Type'] = 'application/json'; }
      const r = await fetch(url, o);
      d = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(d.error || 'Error'), { status: r.status });
    }
  } catch (e) {
    if (e.status === 401 && url !== 'api/login' && !opts.silencio) { start(); throw new Error('Sesión vencida'); }
    throw e;
  }
  if (opts.method && opts.method !== 'GET' && /^api\/eventos/.test(url)) alarmas?.recargar(); // un evento cambió: se rehacen las alarmas
  return d;
}

// Subir un archivo adjunto y obtener su dirección para verlo
export async function subir(url, file) {
  if (mock) return mock.subir(url, file);
  const r = await fetch(url.replace(/^\//, ''), { method: 'POST', body: file, headers: { 'X-Requested-With': 'agenda', 'X-Filename': encodeURIComponent(file.name) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Error al subir');
  return d;
}
const urlArchivo = id => mock ? mock.urlArchivo(id) : 'api/archivos/' + encodeURIComponent(id);
const visor = crearVisor({ el, esc, urlArchivo }); // ver imágenes y PDF sin salir de la app

// ---- Aviso de modo prueba -------------------------------------------------
if (cfg.modo === 'prueba') {
  document.body.classList.add('prueba');
  const b = el('<div class="banner-prueba"></div>');
  document.body.prepend(b);
  const pintarBanner = () => {
    const st = mock?.estado();
    let txt;
    if (st?.remoto) txt = `☁️ datos compartidos en un archivo <a href="${esc(st.url)}" target="_blank" rel="noopener">.json de GitHub</a> (visible en todos los dispositivos). ${st.conToken ? '✔ Este dispositivo puede guardar cambios.' : 'Este dispositivo solo puede <b>ver</b>: conecta tu token para guardar.'} Las contraseñas de prueba quedan visibles en ese archivo.`;
    else if (mock) txt = 'los datos son ficticios y se guardan solo en este navegador.';
    else txt = 'los datos son de prueba (carpeta data-prueba/), no son los de producción.';
    b.innerHTML = `🧪 <b>MODO PRUEBA</b> — ${txt}
      ${st?.remoto ? `<button class="tok">${st.conToken ? 'Desconectar' : 'Conectar'}</button>` : ''}
      ${mock && (!st.remoto || st.conToken) ? '<button class="rst">Restablecer datos de prueba</button>' : ''}`;
    b.querySelector('.tok')?.addEventListener('click', async () => {
      if (st.conToken) { mock.desconectar(); return pintarBanner(); }
      const t = prompt('Pega tu token de GitHub (fine-grained, permiso «Contents: Read and write» solo sobre este repositorio).\nSe guarda únicamente en este dispositivo.');
      if (!t) return;
      try { await mock.conectar(t); toast('Conectado ✔ Ya puedes guardar cambios'); } catch (e) { alert(e.message); }
      pintarBanner();
    });
    b.querySelector('.rst')?.addEventListener('click', async () => {
      if (!confirm(st?.remoto ? '¿Restablecer los datos COMPARTIDOS? Se borran los cambios de todos los dispositivos y se vuelve a los datos de prueba originales.' : '¿Borrar los cambios y volver a los datos de prueba originales?')) return;
      try { await mock.reset(); } catch (e) { alert(e.message); }
    });
  };
  pintarBanner();
}

// ---- App instalable (acceso directo con aspecto de app nativa) ------------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let evInstalar = null;
const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
function actualizarInstalar() { document.querySelectorAll('.inst').forEach(b => { b.hidden = instalada() || !(evInstalar || esIOS); }); }
addEventListener('beforeinstallprompt', e => { e.preventDefault(); evInstalar = e; actualizarInstalar(); });
addEventListener('appinstalled', () => { evInstalar = null; actualizarInstalar(); toast('App instalada ✔'); });
document.addEventListener('click', async e => {
  if (!e.target.closest('.inst')) return;
  if (evInstalar) { evInstalar.prompt(); await evInstalar.userChoice; evInstalar = null; actualizarInstalar(); }
  else alert('Para instalarla en iPhone o iPad: toca el botón Compartir (⬆️) de Safari y elige "Añadir a pantalla de inicio".');
});

// ---- Entrada con usuario y contraseña --------------------------------
export const PERFILES = { admin: 'Administrador', editor: 'Editor', lector: 'Solo lectura' };

function login() {
  alarmas?.detener();
  const cuentas = cfg.modo === 'prueba' && cfg.cuentas?.length ? `<div class="cuentas"><b>Cuentas de prueba</b> (toca una para llenarla)
    ${cfg.cuentas.map(c => `<button type="button" class="cta" data-u="${esc(c.usuario)}" data-c="${esc(c.clave)}"><span>${esc(c.usuario)}</span><small>${esc(PERFILES[c.rol] || c.rol)}</small></button>`).join('')}</div>` : '';
  $app.innerHTML = `<div class="auth">
    <aside class="brand"><div class="mark">📅</div><h1>Mi Agenda</h1>
      <p>Tus eventos y documentos, organizados en un solo lugar.</p>
      <ul><li>Eventos de hoy y mañana al instante</li><li>PDF e imágenes en cada evento</li><li>Usuarios con perfiles y bitácora de actividad</li></ul></aside>
    <section class="panel"><div class="panel-in">
      <h2>Iniciar sesión</h2><p class="sub">Ingresa con tu usuario y contraseña</p>
      <form><label for="usuario">Usuario</label>
        <input id="usuario" class="campo" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" autofocus required>
        <label for="clave" style="margin-top:16px">Contraseña</label>
        <div class="clave"><input id="clave" class="campo" type="password" autocomplete="current-password" required>
          <button type="button" class="ver" aria-label="Mostrar contraseña">Mostrar</button></div>
        <div class="err" role="alert"></div><button class="btn grande">Entrar</button></form>
      <button type="button" class="btn sec inst" hidden style="width:100%;margin-top:14px">📲 Instalar app en este dispositivo</button>${cuentas}
    </div></section></div>`;
  actualizarInstalar();
  const f = $app.querySelector('form'), usr = f.querySelector('#usuario'), inp = f.querySelector('#clave');
  const ver = f.querySelector('.ver');
  ver.onclick = () => { const t = inp.type === 'password'; inp.type = t ? 'text' : 'password'; ver.textContent = t ? 'Ocultar' : 'Mostrar'; inp.focus(); };
  $app.querySelectorAll('.cta').forEach(b => b.onclick = () => { usr.value = b.dataset.u; inp.value = b.dataset.c; f.querySelector('.btn').focus(); });
  f.onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', json: { usuario: usr.value, clave: inp.value } }); start(); }
    catch (er) { f.querySelector('.err').textContent = er.message; inp.select(); }
  };
}

// ---- Cambio de contraseña (obligatorio en el primer acceso, o cuando el usuario quiera) ----
function formClave() {
  return `<form class="f-clave">
    <label for="c-act">Contraseña actual</label><input id="c-act" class="campo" type="password" autocomplete="current-password" required>
    <label for="c-new" style="margin-top:14px">Contraseña nueva</label><input id="c-new" class="campo" type="password" autocomplete="new-password" minlength="3" required>
    <label for="c-rep" style="margin-top:14px">Repite la contraseña nueva</label><input id="c-rep" class="campo" type="password" autocomplete="new-password" minlength="3" required>
    <label style="margin-top:12px;display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" class="ver-c"> Mostrar contraseñas</label>
    <div class="err" role="alert"></div>`;
}
function enlazarClave(form, alTerminar) {
  const campos = [...form.querySelectorAll('input[type=password]')];
  form.querySelector('.ver-c').onchange = e => campos.forEach(c => c.type = e.target.checked ? 'text' : 'password');
  form.onsubmit = async e => {
    e.preventDefault();
    const [act, nue, rep] = campos.map(c => c.value), err = form.querySelector('.err');
    if (nue !== rep) { err.textContent = 'La contraseña nueva y su repetición no coinciden'; return; }
    try { await api('/api/clave', { method: 'POST', json: { actual: act, nueva: nue } }); alTerminar(); }
    catch (er) { err.textContent = er.message; }
  };
}
function claveObligatoria(user) {
  $app.innerHTML = `<div class="auth">
    <aside class="brand"><div class="mark">🔑</div><h1>Crea tu contraseña</h1>
      <p>Por seguridad, la contraseña que te dieron es temporal. Elige una que solo tú conozcas.</p></aside>
    <section class="panel"><div class="panel-in">
      <h2>Hola, ${esc(user.nombre)}</h2><p class="sub">Cambia tu contraseña para continuar</p>
      ${formClave()}<button class="btn grande">Guardar y entrar</button></form>
      <button type="button" class="btn sec salir-c" style="width:100%;margin-top:14px">Salir</button>
    </div></section></div>`;
  enlazarClave($app.querySelector('form'), () => { toast('Contraseña actualizada ✔'); start(); });
  $app.querySelector('.salir-c').onclick = async () => { await api('/api/logout', { method: 'POST' }); login(); };
}
function dialogoClave() {
  const m = el(`<div class="modal"><div class="box"><h2 style="margin-top:0">Cambiar mi contraseña</h2>${formClave()}
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn">Guardar</button><button type="button" class="btn sec cancelar">Cancelar</button></div></form></div></div>`);
  document.body.append(m);
  const cerrar = () => m.remove();
  m.onclick = e => { if (e.target === m) cerrar(); };
  m.querySelector('.cancelar').onclick = cerrar;
  enlazarClave(m.querySelector('form'), () => { cerrar(); toast('Contraseña actualizada ✔'); });
  m.querySelector('input').focus();
}

// ---- Aplicación principal -------------------------------------------
async function start() {
  const me = await api('/api/me', { silencio: true }).catch(() => null);
  if (!me) return login();
  if (me.user.cambiarClave) return claveObligatoria(me.user);

  $app.innerHTML = `<header class="top"><div class="in"><span class="logo">📅 Mi Agenda</span><nav></nav>
    <span class="quien"><span>${esc(me.user.nombre)}</span><span class="badge ${me.user.rol}">${PERFILES[me.user.rol]}</span>
    <button class="btn sec sm inst" hidden>📲 Instalar</button><button class="btn sec sm alarma" title="Alarmas de eventos">⏰<span class="tx"> Alarmas</span></button><button class="btn sec sm clave" title="Cambiar mi contraseña">🔑<span class="tx"> Contraseña</span></button><button class="btn sec sm salir">Salir</button></span></div></header><main></main>`;
  actualizarInstalar();
  $app.querySelector('.clave').onclick = dialogoClave;
  alarmas?.detener();
  alarmas = crearAlarmas({ api, el, esc, toast, alVencer: start, refrescoMs: mock ? 300000 : 120000, push: !mock }); // con GitHub (mock) se consulta menos para no agotar su límite
  $app.querySelector('.alarma').onclick = () => alarmas.configurar();
  alarmas.iniciar(me.user);
  const nav = $app.querySelector('nav'), main = $app.querySelector('main');
  $app.querySelector('.salir').onclick = async () => { await api('/api/logout', { method: 'POST' }); login(); };

  const app = { user: me.user, api, subir, urlArchivo, verArchivos: visor.abrir, el, esc, toast, esEditor: ['editor', 'admin'].includes(me.user.rol), esAdmin: me.user.rol === 'admin', estatico: !!mock, PERFILES };
  const mods = {};
  async function abrir(m) {
    nav.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.id === m.id));
    main.innerHTML = '';
    try {
      mods[m.id] ||= (await import(`./modules/${m.id}/front.js`)).default;
      await mods[m.id].render(main, app);
    } catch (e) { main.textContent = 'No se pudo cargar el módulo: ' + e.message; }
  }
  for (const m of me.modulos) {
    const b = el(`<button class="tab" data-id="${esc(m.id)}">${esc(m.icono || '')} ${esc(m.titulo)}</button>`);
    b.onclick = () => abrir(m);
    nav.append(b);
  }
  if (me.modulos[0]) abrir(me.modulos[0]);
}

start();
