// Crea o restablece la "base de datos" compartida de las pruebas: el archivo agenda-db.json en la rama "db" del repositorio.
// Usa tu sesión de GitHub CLI (gh); no necesita ni guarda ningún token. Los archivos adjuntos de esa rama se borran.
// Uso: node scripts/publicar-db.js [--dry]   (--dry solo muestra el JSON que se publicaría)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const raiz = path.join(__dirname, '..');
const { repo, rama, archivo } = JSON.parse(fs.readFileSync(path.join(raiz, 'config.json'), 'utf8')).github;
const semilla = JSON.parse(fs.readFileSync(path.join(raiz, 'datos-prueba.json'), 'utf8'));

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const db = {
  version: semilla.version,
  usuarios: semilla.usuarios.map(u => ({ id: crypto.randomUUID(), ...u })),
  eventos: semilla.eventos.map(({ dia, ...e }) => {
    const d = new Date(); d.setDate(d.getDate() + dia);
    return { id: crypto.randomUUID(), hora: '', lugar: '', descripcion: '', ...e, fecha: ymd(d), archivos: [] };
  }),
  bitacora: [], ips: [], archivos: {},
};
const contenido = JSON.stringify(db, null, 2) + '\n';
if (process.argv.includes('--dry')) { console.log(contenido); process.exit(0); }

const gh = (metodo, ruta, cuerpo) => {
  const args = ['api', '-X', metodo, ruta];
  if (cuerpo) args.push('--input', '-');
  return JSON.parse(execFileSync('gh', args, { input: cuerpo ? JSON.stringify(cuerpo) : undefined, encoding: 'utf8' }) || 'null');
};

// ¿existe ya la rama?
let cabeza = null;
try { cabeza = gh('GET', `repos/${repo}/git/ref/heads/${rama}`).object.sha; } catch {}

const blob = gh('POST', `repos/${repo}/git/blobs`, { content: contenido, encoding: 'utf-8' });
const arbol = gh('POST', `repos/${repo}/git/trees`, { tree: [{ path: archivo, mode: '100644', type: 'blob', sha: blob.sha }] }); // solo este archivo
const commit = gh('POST', `repos/${repo}/git/commits`, {
  message: cabeza ? 'Restablece los datos de prueba' : 'Datos de prueba (base de datos en JSON)',
  tree: arbol.sha, parents: cabeza ? [cabeza] : [],
});
if (cabeza) gh('PATCH', `repos/${repo}/git/refs/heads/${rama}`, { sha: commit.sha, force: false });
else gh('POST', `repos/${repo}/git/refs`, { ref: `refs/heads/${rama}`, sha: commit.sha });

console.log(`Listo: https://github.com/${repo}/blob/${rama}/${archivo}`);
