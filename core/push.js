// Notificaciones push (Web Push, RFC 8030 / 8291 / 8292) sin dependencias: avisan de los eventos aunque la app esté cerrada.
// - Claves VAPID propias: se generan solas la primera vez y se guardan en el almacén (data/ o SQL).
// - Cada dispositivo se suscribe desde el navegador; el servidor revisa cada 30 s qué avisos tocan y los envía cifrados.
// - Solo se envía a los servicios push conocidos (Google, Mozilla, Apple, Microsoft) para que nadie use el servidor como puente a otras direcciones.
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const store = require('./store');
const auth = require('./auth');

const MIN = 60000;
const PRUEBA = process.env.AGENDA_PUSH_PRUEBA === '1'; // solo para pruebas locales: permite http://localhost como "servicio push"
const CONTACTO = process.env.AGENDA_PUSH_CONTACTO || 'mailto:agenda@example.com'; // algunos servicios (Apple) exigen un contacto en el token VAPID
const SERVICIOS = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/i;

const b64u = b => Buffer.from(b).toString('base64url');
const deb64u = s => Buffer.from(String(s || ''), 'base64url');

const config = store.collection('config-push', []);               // [{ id:'vapid', publica, d, x, y }]
const subs = store.collection('push-suscripciones', []);          // { id: huella del endpoint, uid, endpoint, p256dh, auth, zona, creada }
const enviados = store.collection('push-enviados', []);           // { id: clave del aviso, t } para no repetir avisos
const marcas = new Set(enviados.map(e => e.id));

// ---- Claves VAPID -----------------------------------------------------------------
function vapid() {
  let v = config.find(x => x.id === 'vapid');
  if (!v) {
    const { x, y, d } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    v = { id: 'vapid', publica: b64u(Buffer.concat([Buffer.from([4]), deb64u(x), deb64u(y)])), x, y, d };
    config.push(v); store.save('config-push');
  }
  return v;
}
const clavePublica = () => vapid().publica;

function tokenVapid(audiencia) {
  const v = vapid();
  const cuerpo = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64u(JSON.stringify({ aud: audiencia, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACTO }));
  const clave = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: v.x, y: v.y, d: v.d }, format: 'jwk' });
  return cuerpo + '.' + b64u(crypto.sign('sha256', Buffer.from(cuerpo), { key: clave, dsaEncoding: 'ieee-p1363' }));
}

// ---- Cifrado del mensaje (RFC 8291, aes128gcm) --------------------------------------
// Los parámetros opcionales (sal y clave privada efímera) existen solo para poder probarlo con los vectores del RFC.
function cifrar(mensaje, p256dh, authSecret, { sal, privadaEfimera } = {}) {
  const uaPub = deb64u(p256dh), auth = deb64u(authSecret);
  const ecdh = crypto.createECDH('prime256v1');
  if (privadaEfimera) ecdh.setPrivateKey(deb64u(privadaEfimera)); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secreto = ecdh.computeSecret(uaPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secreto, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  sal = sal ? deb64u(sal) : crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const datos = Buffer.concat([c.update(Buffer.concat([Buffer.from(mensaje), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([asPub.length]), asPub, datos]);
}

// ---- Envío -----------------------------------------------------------------------
function endpointValido(endpoint) {
  try {
    const u = new URL(endpoint);
    if (String(endpoint).length > 700) return false;
    if (PRUEBA && u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) return true;
    return u.protocol === 'https:' && !u.port && SERVICIOS.test(u.hostname);
  } catch { return false; }
}

function enviar(sub, objeto) { // -> { ok, status, gone }
  return new Promise(resolve => {
    try {
      if (!endpointValido(sub.endpoint)) return resolve({ ok: false, status: 0, gone: true });
      const u = new URL(sub.endpoint), cuerpo = cifrar(JSON.stringify(objeto), sub.p256dh, sub.auth);
      const req = (u.protocol === 'http:' ? http : https).request(u, {
        method: 'POST', timeout: 10000,
        headers: {
          Authorization: `vapid t=${tokenVapid(u.origin)}, k=${clavePublica()}`,
          'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': cuerpo.length,
          TTL: '3600', Urgency: 'high',
        },
      }, res => { res.resume(); res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, gone: res.statusCode === 404 || res.statusCode === 410 })); });
      req.on('timeout', () => req.destroy(new Error('tiempo agotado')));
      req.on('error', () => resolve({ ok: false, status: 0, gone: false }));
      req.end(cuerpo);
    } catch { resolve({ ok: false, status: 0, gone: false }); }
  });
}

function quitar(sub) { const i = subs.indexOf(sub); if (i >= 0) { subs.splice(i, 1); store.save('push-suscripciones'); } }
async function enviarA(sub, objeto) { const r = await enviar(sub, objeto); if (r.gone) quitar(sub); return r; }

// ---- Suscripciones -----------------------------------------------------------------
const huella = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const zonaValida = z => { try { new Intl.DateTimeFormat('es', { timeZone: z }); return true; } catch { return false; } };

function suscribir(uid, s, zona) {
  if (!s || !endpointValido(s.endpoint)) return { error: 'Este navegador usa un servicio de notificaciones no admitido' };
  const p256dh = s.keys?.p256dh, authKey = s.keys?.auth;
  if (deb64u(p256dh).length !== 65 || deb64u(authKey).length < 16) return { error: 'Suscripción no válida' };
  if (!zonaValida(zona)) zona = 'UTC';
  const id = huella(s.endpoint);
  const previa = subs.find(x => x.id === id);
  if (previa) Object.assign(previa, { uid, p256dh, auth: authKey, zona }); // un mismo dispositivo: la sesión más reciente se queda con él
  else {
    subs.push({ id, uid, endpoint: s.endpoint, p256dh, auth: authKey, zona, creada: new Date().toISOString() });
    const suyas = subs.filter(x => x.uid === uid);
    for (const viejo of suyas.slice(0, Math.max(0, suyas.length - 10))) subs.splice(subs.indexOf(viejo), 1); // máximo 10 dispositivos por usuario
  }
  store.save('push-suscripciones');
  return { ok: true };
}
function baja(uid, endpoint) {
  const s = subs.find(x => x.id === huella(endpoint) && x.uid === uid);
  if (s) quitar(s);
}
async function prueba(uid) {
  const mias = subs.filter(x => x.uid === uid);
  const r = await Promise.all(mias.map(s => enviarA(s, { titulo: '🔔 Notificaciones activadas', cuerpo: 'Así te avisaremos de tus eventos, aunque la app esté cerrada.', tag: 'prueba' })));
  return { dispositivos: mias.length, enviadas: r.filter(x => x.ok).length };
}

// ---- Cuándo avisar -----------------------------------------------------------------
// Hora de pared (fecha + hora del evento) en la zona horaria del dispositivo -> milisegundos UTC
function aMs(fecha, hora, zona) {
  const [y, mo, d] = fecha.split('-').map(Number), [h, mi] = hora.split(':').map(Number);
  const nominal = Date.UTC(y, mo - 1, d, h, mi);
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const desfase = ms => { const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms; };
    return nominal - desfase(nominal - desfase(nominal)); // dos pasadas para acertar con cambios de horario
  } catch { return nominal; }
}
const fmt = n => n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ' ' + (n % 60) + ' min' : ''}`;

function revisar() {
  const ahora = Date.now(), eventos = store.collection('eventos');
  let cambios = false;
  for (const s of [...subs]) {
    const u = auth.users.find(x => x.id === s.uid);
    if (!u) { quitar(s); continue; }
    const pr = auth.alarmasDe(u);
    if (!pr.activa || !pr.avisos.length) continue;
    for (const ev of eventos) {
      if (!ev.hora || !/^\d{4}-\d{2}-\d{2}$/.test(ev.fecha)) continue;
      if (ev.estado === 'cancelado' || ev.estado === 'pospuesto') continue; // no se avisa de eventos cancelados o pospuestos
      const ini = aMs(ev.fecha, ev.hora, s.zona);
      if (!(ini > ahora - 10 * MIN)) continue;
      const debidos = pr.avisos.filter(m => ahora >= ini - m * MIN && ahora <= (m === 0 ? ini + 10 * MIN : ini));
      const claves = debidos.map(m => `${s.id}|${ev.id}|${ev.fecha}|${ev.hora}|${m}`);
      if (!claves.some(k => !marcas.has(k))) continue;
      for (const k of claves) if (!marcas.has(k)) { marcas.add(k); enviados.push({ id: k, t: ahora }); cambios = true; }
      const faltan = Math.round((ini - ahora) / MIN);
      enviarA(s, { titulo: '⏰ ' + ev.titulo, cuerpo: (faltan <= 0 ? 'Empieza ahora' : 'Empieza en ' + fmt(faltan)) + ' · ' + ev.hora + (ev.lugar ? ' · ' + ev.lugar : ''), tag: 'ev-' + ev.id })
        .then(r => { if (!r.ok && !r.gone) { for (const k of claves) { marcas.delete(k); const i = enviados.findIndex(e => e.id === k); if (i >= 0) enviados.splice(i, 1); } store.save('push-enviados'); } }); // falló: se reintenta en la próxima vuelta
    }
  }
  const limite = ahora - 3 * 86400e3;
  for (let i = enviados.length - 1; i >= 0; i--) if (enviados[i].t < limite) { marcas.delete(enviados[i].id); enviados.splice(i, 1); cambios = true; }
  if (cambios) store.save('push-enviados');
}

function iniciar() { vapid(); const t = setInterval(() => { try { revisar(); } catch (e) { console.error('Push:', e.message); } }, 30000); t.unref?.(); }

module.exports = { clavePublica, suscribir, baja, prueba, iniciar, revisar, cifrar, aMs, endpointValido, tokenVapid };
