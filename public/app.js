// Núcleo del frontend: login, barra de pestañas y carga dinámica de módulos.
// Un módulo (modules/<id>/front.js) exporta: export default { render(contenedor, app) }
// Funciona con el servidor real o, en modo prueba estático (GitHub Pages), con mock-api.js.
// Las rutas son relativas (sin "/" inicial) para que funcione también bajo /nombre-del-repo/.
const $app = document.getElementById('app');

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
  mock = crearMock(semilla, modulos);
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
  return d;
}

// Subir un archivo adjunto y obtener su dirección para verlo
async function subir(url, file) {
  if (mock) return mock.subir(url, file);
  const r = await fetch(url.replace(/^\//, ''), { method: 'POST', body: file, headers: { 'X-Requested-With': 'agenda', 'X-Filename': encodeURIComponent(file.name) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Error al subir');
  return d;
}
const urlArchivo = id => mock ? mock.urlArchivo(id) : 'api/archivos/' + encodeURIComponent(id);

// ---- Aviso de modo prueba -------------------------------------------------
if (cfg.modo === 'prueba') {
  document.body.classList.add('prueba');
  const b = el(`<div class="banner-prueba">🧪 <b>MODO PRUEBA</b> — ${mock
    ? 'los datos son ficticios y se guardan solo en este navegador.'
    : 'los datos son de prueba (carpeta data-prueba/), no son los de producción.'}
    ${mock ? '<button class="rst">Restablecer datos de prueba</button>' : ''}</div>`);
  b.querySelector('.rst')?.addEventListener('click', () => { if (confirm('¿Borrar los cambios y volver a los datos de prueba originales?')) mock.reset(); });
  document.body.prepend(b);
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

// ---- Aplicación principal -------------------------------------------
async function start() {
  const me = await api('/api/me', { silencio: true }).catch(() => null);
  if (!me) return login();

  $app.innerHTML = `<header class="top"><div class="in"><span class="logo">📅 Mi Agenda</span><nav></nav>
    <span class="quien"><span>${esc(me.user.nombre)}</span><span class="badge ${me.user.rol}">${PERFILES[me.user.rol]}</span>
    <button class="btn sec sm inst" hidden>📲 Instalar</button><button class="btn sec sm salir">Salir</button></span></div></header><main></main>`;
  actualizarInstalar();
  const nav = $app.querySelector('nav'), main = $app.querySelector('main');
  $app.querySelector('.salir').onclick = async () => { await api('/api/logout', { method: 'POST' }); login(); };

  const app = { user: me.user, api, subir, urlArchivo, el, esc, toast, esEditor: ['editor', 'admin'].includes(me.user.rol), esAdmin: me.user.rol === 'admin', estatico: !!mock, PERFILES };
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
