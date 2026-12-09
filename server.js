// Punto de entrada: primero conecta el almacén de datos (SQL Server si está configurado) y luego arranca la app (app.js).
require('./core/store').init()
  .then(() => require('./app'))
  .catch(e => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
