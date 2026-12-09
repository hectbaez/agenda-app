# Cómo agregar un módulo nuevo

1. Crea una carpeta en `modules/`, por ejemplo `modules/notas/`.
2. Dentro agrega:
   - `module.json` → `{ "titulo": "Notas", "icono": "📝", "orden": 5 }`
     (opcional: `"roles": ["editor"]` para ocultarlo a los lectores)
   - `index.js` (opcional, backend) → `module.exports = ({ route, send, json, raw, store, auth }) => { ... }`
     - `route('GET', '/api/notas', 'any', (req, res, { params, query, user }) => send(res, 200, [...]))`
     - rol: `'any'` (cualquier perfil), `'editor'` (solo editores) o `undefined` (público)
     - `store.collection('notas', [])` + `store.save('notas')` para guardar datos en `data/notas.json`
   - `front.js` (opcional, pantalla) → `export default { async render(contenedor, app) { ... } }`
     - `app` trae: `api`, `el`, `esc`, `toast`, `user`, `esEditor`
3. Reinicia el servidor. La pestaña aparece sola.

Ejemplos reales: `eventos/` y `usuarios/`.
