// Alarmas de eventos. Suenan en el navegador mientras la app esté abierta (también en segundo plano o en otra pestaña).
// Cada usuario elige cuánto antes quiere el aviso (preferencias guardadas en el servidor, /api/preferencias).
// No importa app.js (evita ciclos): recibe lo que necesita.
const AVISOS = [[0, 'Al comenzar el evento'], [5, '5 minutos antes'], [10, '10 minutos antes'], [15, '15 minutos antes'], [30, '30 minutos antes'], [60, '1 hora antes'], [120, '2 horas antes'], [1440, '1 día antes']];
const SONIDOS = { campana: '🔔 Campana', bocina: '📣 Bocina', digital: '⏰ Reloj digital' };
const BASE = { activa: true, avisos: [60], sonido: 'campana', volumen: 0.8 };
const MIN = 60000;

export function crearAlarmas({ api, el, esc, toast, alVencer = () => {}, refrescoMs = 120000, push = false }) {
  let prefs = { ...BASE }, eventos = [], usuario = null, vistas = {}, pospuestas = [], activas = [];
  let ctx = null, timers = [], sonando = null, modal = null, aviso = null, tituloOriginal = document.title;

  // ---- Sonido (se genera con Web Audio: no hay archivos de audio) ----------
  function audio() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().then(avisoSonido).catch(() => {});
    return ctx;
  }
  function tono(f, t0, dur, tipo, v) {
    const c = ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + t0;
    o.type = tipo; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const CICLOS = { // cada ciclo devuelve su duración en segundos
    campana: v => { for (const t of [0, 0.7, 1.4]) { tono(784, t, 1.3, 'sine', v * 0.5); tono(1568, t, 0.9, 'sine', v * 0.25); tono(2093, t, 0.5, 'sine', v * 0.12); } return 2.8; },
    bocina: v => { for (let i = 0; i < 4; i++) tono(i % 2 ? 330 : 494, i * 0.4, 0.38, 'sawtooth', v * 0.35); return 1.7; },
    digital: v => { for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) tono(1800, r + i * 0.15, 0.08, 'square', v * 0.3); return 2; },
  };
  function sonar() { // repite el sonido hasta que se cierre el aviso (máximo 40 s)
    parar();
    if (!audio()) return;
    const bucle = () => { if (!sonando) return; const d = CICLOS[prefs.sonido]?.(prefs.volumen) ?? 2; sonando.t = setTimeout(bucle, (d + 0.8) * 1000); };
    sonando = { t: null, tope: setTimeout(parar, 40000) };
    bucle();
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([300, 150, 300, 150, 300]); // el navegador solo deja vibrar tras un toque
  }
  function parar() { if (sonando) { clearTimeout(sonando.t); clearTimeout(sonando.tope); sonando = null; } }
  const sonidoListo = () => !!ctx && ctx.state === 'running';

  // Aviso arriba cuando el navegador aún no deja sonar (hace falta un toque en la página)
  function avisoSonido() {
    const falta = prefs.activa && usuario && !sonidoListo();
    if (falta && !aviso) {
      aviso = el('<div class="alarma-aviso" role="button">🔕 Toca aquí para activar el sonido de las alarmas</div>');
      aviso.onclick = () => { audio(); setTimeout(avisoSonido, 300); };
      document.body.prepend(aviso);
    } else if (!falta && aviso) { aviso.remove(); aviso = null; }
  }

  // ---- Notificaciones del sistema (salen aunque la pestaña esté oculta) ----
  async function notificar(titulo, cuerpo, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const op = { body: cuerpo, tag, renotify: true, requireInteraction: true, vibrate: [300, 150, 300], icon: 'icons/icon-192.png' };
    try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) return reg.showNotification(titulo, op); } catch {}
    try { new Notification(titulo, op); } catch {}
  }

  // ---- Notificaciones push (el servidor avisa aunque la app esté cerrada) ------
  const pushSoportado = () => push && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const zona = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const aBytes = b64 => Uint8Array.from(atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const aB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function suscripcion() { try { return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null; } catch { return null; } }

  async function activarPush() { // pide permiso, suscribe este dispositivo y avisa al servidor
    if (!pushSoportado()) throw new Error('Este navegador no admite notificaciones push');
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') throw new Error('Las notificaciones están bloqueadas: permítelas en los permisos del sitio del navegador');
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('El servicio de la app aún no está listo: recarga la página e inténtalo otra vez')), 8000))]);
    const { publica } = await api('/api/push/clave');
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey && aB64(sub.options.applicationServerKey) !== publica) { await sub.unsubscribe(); sub = null; } // las claves del servidor cambiaron
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(publica) });
    await api('/api/push/suscribir', { method: 'POST', json: { suscripcion: sub.toJSON(), zona: zona() } });
  }
  async function desactivarPush() {
    const sub = await suscripcion();
    if (!sub) return;
    await api('/api/push/baja', { method: 'POST', json: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  }
  async function sincronizarPush() { // al entrar: si este dispositivo ya estaba suscrito, se asocia a este usuario y su zona horaria
    if (!pushSoportado() || Notification.permission !== 'granted') return;
    const sub = await suscripcion();
    if (sub) api('/api/push/suscribir', { method: 'POST', json: { suscripcion: sub.toJSON(), zona: zona() }, silencio: true }).catch(() => {});
  }

  // ---- Cuándo suena ----------------------------------------------------------
  const inicio = e => new Date(e.fecha + 'T' + e.hora + ':00').getTime();
  const vigente = e => e.estado !== 'cancelado' && e.estado !== 'pospuesto'; // los cancelados y pospuestos no tienen alarma
  const fmt = n => n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ' ' + (n % 60) + ' min' : ''}`;
  const texto = a => { const f = Math.round((a.ini - Date.now()) / MIN); return (f <= 0 ? 'Empieza ahora' : 'Empieza en ' + fmt(f)) + ' · ' + a.ev.hora; };

  function leerVistas() { try { return JSON.parse(localStorage.getItem('agenda_alarmas_' + usuario.id) || '{}'); } catch { return {}; } }
  function guardarVistas() {
    const limite = Date.now() - 3 * 86400e3;
    for (const k of Object.keys(vistas)) if (vistas[k] < limite) delete vistas[k];
    try { localStorage.setItem('agenda_alarmas_' + usuario.id, JSON.stringify(vistas)); } catch {}
  }

  function tick() {
    avisoSonido();
    if (!prefs.activa) return;
    const ahora = Date.now(), nuevas = [];
    for (const ev of eventos) {
      if (!ev.hora || !vigente(ev)) continue; // sin hora no hay alarma; cancelados y pospuestos tampoco
      const ini = inicio(ev);
      if (!(ini > ahora - 10 * MIN)) continue;
      const debidos = prefs.avisos.filter(m => ahora >= ini - m * MIN && ahora <= (m === 0 ? ini + 10 * MIN : ini));
      const sin = debidos.filter(m => !vistas[`${ev.id}|${ev.fecha}|${ev.hora}|${m}`]);
      if (!sin.length) continue;
      debidos.forEach(m => vistas[`${ev.id}|${ev.fecha}|${ev.hora}|${m}`] = ahora); // si se juntan varios avisos, suena uno solo
      nuevas.push({ ev, ini });
    }
    for (const p of pospuestas.filter(p => ahora >= p.cuando)) { pospuestas.splice(pospuestas.indexOf(p), 1); nuevas.push({ ev: p.ev, ini: inicio(p.ev) }); }
    if (nuevas.length) { guardarVistas(); disparar(nuevas); }
  }

  function disparar(lista) {
    for (const a of lista) {
      const i = activas.findIndex(x => x.ev.id === a.ev.id);
      if (i >= 0) activas.splice(i, 1);
      activas.push(a);
      notificar('⏰ ' + a.ev.titulo, texto(a) + (a.ev.lugar ? ' · ' + a.ev.lugar : ''), 'ev-' + a.ev.id);
    }
    pintar();
    sonar();
  }

  function pintar() {
    if (!activas.length) { modal?.remove(); modal = null; parar(); document.title = tituloOriginal; return; }
    if (!modal) {
      modal = el('<div class="modal alarma-modal"><div class="box"></div></div>');
      modal.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.s !== undefined) return parar();
        const i = b.dataset.o ?? b.dataset.p; if (i === undefined) return;
        const [a] = activas.splice(+i, 1);
        if (b.dataset.p !== undefined) { pospuestas.push({ ev: a.ev, cuando: Date.now() + 5 * MIN }); toast('Te aviso de nuevo en 5 minutos'); }
        pintar();
      });
      document.body.append(modal);
    }
    document.title = '⏰ ' + activas[0].ev.titulo;
    modal.querySelector('.box').innerHTML = `<h2 style="margin-top:0"><span class="alarma-pulso">⏰</span> ${activas.length > 1 ? 'Próximos eventos' : 'Próximo evento'}</h2>
      ${activas.map((a, i) => `<div class="alarma-item"><div><b>${esc(a.ev.titulo)}</b><br><small>${esc(texto(a))}${a.ev.lugar ? ' · 📍 ' + esc(a.ev.lugar) : ''}</small></div>
        <div class="alarma-bt"><button class="btn sec sm" data-p="${i}">Posponer 5 min</button><button class="btn sm" data-o="${i}">Entendido</button></div></div>`).join('')}
      ${sonando ? '<div style="margin-top:14px;text-align:right"><button class="btn sec sm" data-s>🔇 Silenciar sonido</button></div>' : ''}`;
  }

  // ---- Datos -----------------------------------------------------------------
  async function recargar() {
    try {
      eventos = await api('/api/eventos?auto=1', { silencio: true });
      // Si un evento se canceló o pospuso mientras sonaba o estaba en espera, se retira el aviso
      const ok = a => { const ev = eventos.find(x => x.id === a.ev.id); return ev && vigente(ev); };
      const n = activas.length;
      activas = activas.filter(ok); pospuestas = pospuestas.filter(p => ok(p));
      if (activas.length !== n) pintar();
      tick();
    }
    catch (e) { if (e.status === 401) { detener(); alVencer(); } }
  }
  const vis = () => { if (!document.hidden) { recargar(); tick(); } };

  async function iniciar(u) {
    detener();
    usuario = u; vistas = leerVistas();
    try { prefs = { ...BASE, ...(await api('/api/preferencias', { silencio: true })).alarmas }; } catch { prefs = { ...BASE }; }
    sincronizarPush();
    audio(); // si el navegador lo permite, queda listo; si no, aparece el aviso para tocar
    document.addEventListener('pointerdown', audio, true);
    document.addEventListener('keydown', audio, true);
    document.addEventListener('visibilitychange', vis);
    timers = [setInterval(tick, 15000), setInterval(recargar, refrescoMs)];
    await recargar();
    avisoSonido();
  }
  function detener() {
    timers.forEach(clearInterval); timers = [];
    document.removeEventListener('pointerdown', audio, true);
    document.removeEventListener('keydown', audio, true);
    document.removeEventListener('visibilitychange', vis);
    parar(); activas = []; pospuestas = []; modal?.remove(); modal = null; aviso?.remove(); aviso = null; usuario = null;
    document.title = tituloOriginal;
  }

  // ---- Pantalla de configuración ------------------------------------------
  function proxima() {
    const ahora = Date.now();
    let mejor = null;
    for (const ev of eventos) {
      if (!ev.hora || !vigente(ev)) continue;
      const ini = inicio(ev);
      for (const m of prefs.avisos) { const t = ini - m * MIN; if (t > ahora && (!mejor || t < mejor.t)) mejor = { t, ev, m }; }
    }
    if (!mejor) return 'No hay alarmas pendientes para los próximos eventos.';
    const d = new Date(mejor.t);
    return `Próxima alarma: «${mejor.ev.titulo}» el ${d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}.`;
  }

  function configurar() {
    const p = { ...prefs, avisos: [...prefs.avisos] };
    const permiso = () => !('Notification' in window) ? 'Este navegador no admite notificaciones del sistema.'
      : Notification.permission === 'granted' ? '✔ Notificaciones del sistema activadas.'
      : Notification.permission === 'denied' ? 'Las notificaciones están bloqueadas: se activan desde los permisos del sitio en el navegador.'
      : 'Las notificaciones del sistema avisan aunque la pestaña esté oculta.';
    const m = el(`<div class="modal"><div class="box"><h2 style="margin-top:0">⏰ Alarmas de eventos</h2>
      <label class="chk"><input type="checkbox" class="a-on"> <b>Activar alarmas</b></label>
      <p class="sub" style="margin:14px 0 4px"><b>¿Cuándo debe sonar?</b> (puedes marcar varias)</p>
      ${AVISOS.map(([min, txt]) => `<label class="chk"><input type="checkbox" class="a-min" value="${min}"> ${txt}</label>`).join('')}
      <p class="sub" style="margin:14px 0 4px"><b>Sonido</b></p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <select class="campo a-son" style="width:auto">${Object.entries(SONIDOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <input type="range" class="a-vol" min="10" max="100" step="5" aria-label="Volumen" style="flex:1;min-width:120px">
        <button type="button" class="btn sec sm a-prob">▶ Probar</button></div>
      <p class="sub a-perm" style="margin:14px 0 6px">${permiso()}</p>
      <button type="button" class="btn sec sm a-notif" ${'Notification' in window && Notification.permission === 'default' ? '' : 'hidden'}>Permitir notificaciones</button>
      <div class="a-push" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px" hidden>
        <p class="sub" style="margin:0 0 6px"><b>🔔 Notificaciones push</b> — te avisan del evento aunque la app esté cerrada</p>
        <p class="sub a-push-est" style="margin:0 0 8px"></p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn sec sm a-push-on" hidden>Activar en este dispositivo</button>
          <button type="button" class="btn sec sm a-push-test" hidden>Enviar prueba</button><button type="button" class="btn sec sm a-push-off" hidden>Desactivar</button></div></div>
      <p class="sub a-prox" style="margin:14px 0 0">${esc(proxima())}</p>
      <p class="sub" style="margin:10px 0 0;font-size:13px">El sonido de las alarmas funciona mientras la app esté abierta en este dispositivo (puede estar en segundo plano). Con las notificaciones push activadas, el aviso llega también con la app cerrada. Los eventos sin hora no tienen alarma.</p>
      <div class="err" role="alert"></div>
      <div style="display:flex;gap:10px;margin-top:14px"><button class="btn a-ok">Guardar</button><button type="button" class="btn sec a-no">Cancelar</button></div></div></div>`);
    document.body.append(m);
    const q = s => m.querySelector(s);
    q('.a-on').checked = p.activa;
    m.querySelectorAll('.a-min').forEach(c => c.checked = p.avisos.includes(+c.value));
    q('.a-son').value = p.sonido; q('.a-vol').value = Math.round(p.volumen * 100);
    const cerrar = () => m.remove();
    m.onclick = e => { if (e.target === m) cerrar(); };
    q('.a-no').onclick = cerrar;
    q('.a-prob').onclick = () => { if (audio()) { const d = CICLOS[q('.a-son').value](q('.a-vol').value / 100); toast('Sonando…'); return d; } toast('Este navegador no permite sonidos'); };
    q('.a-notif').onclick = async () => { await Notification.requestPermission(); q('.a-perm').textContent = permiso(); q('.a-notif').hidden = Notification.permission !== 'default'; };
    // Sección de notificaciones push (solo con servidor real)
    const pintarPush = async () => {
      if (!push) return;
      q('.a-push').hidden = false;
      const [on, test, off, est] = ['.a-push-on', '.a-push-test', '.a-push-off', '.a-push-est'].map(q);
      if (!pushSoportado()) {
        est.textContent = /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches
          ? 'En iPhone y iPad hay que instalar la app primero: Safari → Compartir → «Añadir a pantalla de inicio», y activarlas desde el ícono.'
          : 'Este navegador no admite notificaciones push (se necesita HTTPS).';
        on.hidden = test.hidden = off.hidden = true; return;
      }
      const activa = !!(await suscripcion()) && Notification.permission === 'granted';
      est.textContent = activa ? '✔ Activadas en este dispositivo.' : 'No están activadas en este dispositivo.';
      on.hidden = activa; test.hidden = off.hidden = !activa;
    };
    q('.a-push-on').onclick = async () => { try { await activarPush(); toast('Notificaciones push activadas ✔'); } catch (e) { q('.err').textContent = e.message; } pintarPush(); };
    q('.a-push-off').onclick = async () => { try { await desactivarPush(); toast('Notificaciones push desactivadas'); } catch (e) { q('.err').textContent = e.message; } pintarPush(); };
    q('.a-push-test').onclick = async () => {
      try { const r = await api('/api/push/prueba', { method: 'POST', json: {} }); toast(r.enviadas ? 'Prueba enviada: debe llegar en unos segundos' : 'No se pudo enviar (¿notificaciones bloqueadas en este dispositivo?)'); }
      catch (e) { q('.err').textContent = e.message; }
    };
    pintarPush();
    q('.a-ok').onclick = async () => {
      const nuevo = { activa: q('.a-on').checked, avisos: [...m.querySelectorAll('.a-min:checked')].map(c => +c.value), sonido: q('.a-son').value, volumen: q('.a-vol').value / 100 };
      if (nuevo.activa && !nuevo.avisos.length) { q('.err').textContent = 'Marca al menos un momento para el aviso, o desactiva las alarmas.'; return; }
      try {
        prefs = { ...BASE, ...(await api('/api/preferencias', { method: 'PUT', json: { alarmas: nuevo } })).alarmas };
        cerrar(); audio(); tick(); toast(prefs.activa ? 'Alarmas guardadas ✔' : 'Alarmas desactivadas');
      } catch (er) { q('.err').textContent = er.message; }
    };
  }

  return { iniciar, detener, recargar, configurar };
}
