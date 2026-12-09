// Borra la data de prueba del servidor (data-prueba/). Se vuelve a sembrar desde datos-prueba.json al iniciar.
// Nunca toca data/ (producción). Uso: node scripts/reset-prueba.js
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'data-prueba');
fs.rmSync(dir, { recursive: true, force: true });
console.log('data-prueba/ borrada. Al iniciar en modo prueba se vuelve a cargar desde datos-prueba.json.');
