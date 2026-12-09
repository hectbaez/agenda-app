// Genera los íconos de la app instalable (public/icons/*.png) sin dependencias.
// Uso: node scripts/make-icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function chunk(t, d) {
  const l = Buffer.alloc(4); l.writeUInt32BE(d.length);
  const td = Buffer.concat([Buffer.from(t), d]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([l, td, c]);
}
function png(S, px) {
  const row = S * 4 + 1, raw = Buffer.alloc(row * S);
  for (let y = 0; y < S; y++) { raw[y * row] = 0; px.copy(raw, y * row + 1, y * S * 4, (y + 1) * S * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Distancia con signo a un rectángulo redondeado (centro cx,cy; mitades hx,hy; radio r)
const sdRR = (px, py, cx, cy, hx, hy, r) => {
  const qx = Math.abs(px - cx) - (hx - r), qy = Math.abs(py - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdC = (px, py, cx, cy, r) => Math.hypot(px - cx, py - cy) - r;
const cov = (d, pxs) => Math.min(1, Math.max(0, 0.5 - d / pxs));

// escala: tamaño del dibujo respecto al lienzo; redondeado: esquinas transparentes (ícono "any")
function dibujar(S, { escala = 1, redondeado = false } = {}) {
  const px = Buffer.alloc(S * S * 4);
  const pxs = 512 / S / escala;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const X = (i + 0.5) / S * 512, Y = (j + 0.5) / S * 512;
    const x = 256 + (X - 256) / escala, y = 256 + (Y - 256) / escala;
    let R = 0, G = 0, B = 0, A = 0;
    const capa = (a, r, g, b) => {
      if (a <= 0) return;
      const oa = a + A * (1 - a);
      R = (r * a + R * A * (1 - a)) / oa; G = (g * a + G * A * (1 - a)) / oa; B = (b * a + B * A * (1 - a)) / oa; A = oa;
    };
    // fondo con degradado azul
    const t = (X + Y) / 1024;
    const fondo = redondeado ? cov(sdRR(X, Y, 256, 256, 256, 256, 112), 512 / S) : 1;
    capa(fondo, 37 + (30 - 37) * t, 99 + (58 - 99) * t, 235 + (138 - 235) * t);
    // anillas del calendario (detrás del cuerpo)
    capa(cov(sdRR(x, y, 186, 150, 13, 38, 13), pxs), 255, 255, 255);
    capa(cov(sdRR(x, y, 326, 150, 13, 38, 13), pxs), 255, 255, 255);
    // cuerpo blanco y encabezado ámbar
    const cuerpo = cov(sdRR(x, y, 256, 282, 150, 138, 30), pxs);
    capa(cuerpo, 255, 255, 255);
    capa(cuerpo * cov(y - 232, pxs), 245, 158, 11);
    // anillas encima del encabezado (con borde para que se vean)
    capa(cov(sdRR(x, y, 186, 160, 11, 26, 11), pxs), 30, 58, 138);
    capa(cov(sdRR(x, y, 326, 160, 11, 26, 11), pxs), 30, 58, 138);
    // cuadrícula de días
    for (const cy of [282, 330, 378]) for (const cx of [166, 226, 286, 346]) {
      const hoy = cx === 286 && cy === 330;
      capa(cov(sdC(x, y, cx, cy, hoy ? 21 : 15), pxs), hoy ? 37 : 191, hoy ? 99 : 208, hoy ? 235 : 250);
    }
    const o = (j * S + i) * 4;
    px[o] = Math.round(R); px[o + 1] = Math.round(G); px[o + 2] = Math.round(B); px[o + 3] = Math.round(A * 255);
  }
  return png(S, px);
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), dibujar(192, { redondeado: true }));
fs.writeFileSync(path.join(out, 'icon-512.png'), dibujar(512, { redondeado: true }));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), dibujar(512, { escala: 0.78 })); // contenido en la zona segura
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), dibujar(180, { escala: 0.9 }));
console.log('Íconos generados en public/icons/');
