// Genera la carpeta docs/ con la versión estática "modo prueba" para GitHub Pages.
// Uso: node scripts/build-pages.js   (luego commit + push; Pages publica /docs de la rama main)
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const out = process.env.PAGES_OUT ? path.resolve(process.env.PAGES_OUT) : path.join(raiz, 'docs'); // PAGES_OUT solo para pruebas
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(raiz, 'public'), out, { recursive: true });

const modulos = [];
const base = path.join(raiz, 'modules');
for (const dir of fs.readdirSync(base)) {
  const mf = path.join(base, dir, 'module.json');
  if (!fs.existsSync(mf)) continue;
  fs.mkdirSync(path.join(out, 'modules', dir), { recursive: true });
  const front = path.join(base, dir, 'front.js');
  if (fs.existsSync(front)) fs.copyFileSync(front, path.join(out, 'modules', dir, 'front.js'));
  modulos.push({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), id: dir });
}
modulos.sort((a, b) => (a.orden || 99) - (b.orden || 99));
fs.writeFileSync(path.join(out, 'modules', 'index.json'), JSON.stringify(modulos, null, 2));

fs.copyFileSync(path.join(raiz, 'datos-prueba.json'), path.join(out, 'datos-prueba.json'));
const datos = JSON.parse(fs.readFileSync(path.join(raiz, 'datos-prueba.json'), 'utf8'));
const gh = JSON.parse(fs.readFileSync(path.join(raiz, 'config.json'), 'utf8')).github; // datos compartidos en un .json de GitHub
fs.writeFileSync(path.join(out, 'config.json'), JSON.stringify({
  modo: 'prueba', estatico: true,
  ...(gh ? { almacen: { ...gh, ...(process.env.PAGES_GH_API ? { api: process.env.PAGES_GH_API } : {}) } } : {}),
  cuentas: datos.usuarios.map(({ usuario, clave, rol }) => ({ usuario, clave, rol })),
}, null, 2));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('docs/ generado con', modulos.length, 'módulos');
