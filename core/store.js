// Almacén de datos. Dos modos con la misma interfaz:
//  - Archivos JSON (por defecto): una colección = un archivo en /data. Sin dependencias.
//  - SQL Server / Azure SQL: si existe la variable AGENDA_SQL (cadena de conexión) o "sql.conexion" en config.json.
//    Las colecciones se cargan en memoria al arrancar (init) y cada save() escribe solo lo que cambió.
// Importante en modo SQL: usar UNA sola instancia de la app (los datos viven en memoria y se escriben a la base).
const fs = require('fs');
const path = require('path');

const config = require('./config');

const CONEXION = process.env.AGENDA_SQL || config.sql?.conexion || '';
const usaSQL = !!CONEXION;
const MAX_BITACORA_MEMORIA = 20000; // registros recientes que se mantienen en memoria para consultar (la base guarda todos)

// En modo prueba los datos viven aparte (data-prueba/) para no mezclarlos con producción
const DATA = path.join(__dirname, '..', config.modo === 'prueba' ? 'data-prueba' : 'data');
if (!usaSQL) fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });

const cache = {};
let sql = null, pool = null;
const snap = {};          // SQL: colección -> Map(id -> JSON guardado) para escribir solo los cambios
const bitacoraMem = [];   // SQL: registros recientes de la bitácora
let cola = Promise.resolve(); // las escrituras a la base se hacen de una en una y en orden
const encolar = fn => (cola = cola.then(fn).catch(e => console.error('SQL:', e.message)));

const idDe = r => String(r.id ?? r.ip);

// ---- Arranque (solo SQL) --------------------------------------------------
async function init() {
  if (!usaSQL) return;
  sql = require('mssql'); // única dependencia: solo se carga si se usa SQL Server
  // Azure SQL serverless se pausa si no se usa: la primera conexión puede tardar o fallar mientras despierta
  for (let intento = 1; ; intento++) {
    try { pool = await new sql.ConnectionPool(CONEXION).connect(); break; }
    catch (e) {
      if (intento >= 6) throw e;
      console.log(`SQL no responde (${e.message}); reintento ${intento}/5 en 15 s…`);
      await new Promise(r => setTimeout(r, 15000));
    }
  }
  pool.on('error', e => console.error('SQL (conexión):', e.message));
  await pool.request().batch(`
    IF OBJECT_ID('dbo.registros') IS NULL CREATE TABLE dbo.registros (
      coleccion NVARCHAR(50) NOT NULL, id NVARCHAR(100) NOT NULL, datos NVARCHAR(MAX) NOT NULL,
      CONSTRAINT PK_registros PRIMARY KEY (coleccion, id));
    IF OBJECT_ID('dbo.bitacora') IS NULL CREATE TABLE dbo.bitacora (
      n BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_bitacora PRIMARY KEY,
      t DATETIME2(3) NOT NULL, usuario NVARCHAR(60) NOT NULL, nombre NVARCHAR(100) NOT NULL, rol NVARCHAR(20) NOT NULL,
      ip NVARCHAR(64) NOT NULL, accion NVARCHAR(100) NOT NULL, detalle NVARCHAR(500) NOT NULL);
    IF OBJECT_ID('dbo.adjuntos') IS NULL CREATE TABLE dbo.adjuntos (
      id NVARCHAR(100) NOT NULL CONSTRAINT PK_adjuntos PRIMARY KEY, datos VARBINARY(MAX) NOT NULL);`);

  const reg = await pool.request().query('SELECT coleccion, id, datos FROM dbo.registros');
  for (const r of reg.recordset) {
    (cache[r.coleccion] ||= []).push(JSON.parse(r.datos));
    (snap[r.coleccion] ||= new Map()).set(r.id, r.datos);
  }
  const bit = await pool.request().query(`SELECT TOP (${MAX_BITACORA_MEMORIA}) t, usuario, nombre, rol, ip, accion, detalle FROM dbo.bitacora ORDER BY n DESC`);
  for (const r of bit.recordset.reverse()) bitacoraMem.push({ ...r, t: r.t.toISOString() });
  console.log(`SQL Server conectado (${bitacoraMem.length} registros recientes de bitácora)`);
}

// ---- Colecciones ------------------------------------------------------------
function collection(name, defaults = []) {
  const file = path.join(DATA, name + '.json');
  if (!cache[name]) {
    if (usaSQL) { cache[name] = defaults; save(name); }
    else {
      try { cache[name] = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch { cache[name] = defaults; save(name); }
    }
  }
  return cache[name];
}

function save(name) {
  if (!usaSQL) {
    const file = path.join(DATA, name + '.json');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cache[name], null, 2));
    fs.renameSync(tmp, file); // escritura atómica
    return;
  }
  const actual = new Map(cache[name].map(r => [idDe(r), JSON.stringify(r)]));
  const previo = snap[name] || new Map();
  const cambios = [...actual].filter(([id, j]) => previo.get(id) !== j);
  const borrar = [...previo.keys()].filter(id => !actual.has(id));
  snap[name] = actual;
  if (!cambios.length && !borrar.length) return;
  encolar(async () => {
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      for (const [id, j] of cambios) {
        await new sql.Request(tx).input('c', sql.NVarChar(50), name).input('i', sql.NVarChar(100), id).input('d', sql.NVarChar(sql.MAX), j)
          .query(`MERGE dbo.registros AS t USING (SELECT @c AS c, @i AS i) AS s ON t.coleccion = s.c AND t.id = s.i
                  WHEN MATCHED THEN UPDATE SET datos = @d
                  WHEN NOT MATCHED THEN INSERT (coleccion, id, datos) VALUES (@c, @i, @d);`);
      }
      for (const id of borrar) {
        await new sql.Request(tx).input('c', sql.NVarChar(50), name).input('i', sql.NVarChar(100), id)
          .query('DELETE FROM dbo.registros WHERE coleccion = @c AND id = @i');
      }
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => {});
      if (snap[name] === actual) snap[name] = previo; // el próximo save() reintenta estos cambios
      throw e;
    }
  });
}

// ---- Bitácora (solo SQL; en modo JSON la maneja core/audit.js con su archivo) ----------
function bitacoraAdd(e) {
  bitacoraMem.push(e);
  if (bitacoraMem.length > MAX_BITACORA_MEMORIA) bitacoraMem.shift();
  encolar(() => pool.request()
    .input('t', sql.DateTime2(3), new Date(e.t)).input('u', sql.NVarChar(60), e.usuario).input('n', sql.NVarChar(100), e.nombre)
    .input('r', sql.NVarChar(20), e.rol).input('ip', sql.NVarChar(64), e.ip).input('a', sql.NVarChar(100), e.accion).input('d', sql.NVarChar(500), e.detalle)
    .query('INSERT INTO dbo.bitacora (t, usuario, nombre, rol, ip, accion, detalle) VALUES (@t, @u, @n, @r, @ip, @a, @d)'));
}

// ---- Archivos adjuntos ------------------------------------------------------
const UPLOADS = path.join(DATA, 'uploads');
async function guardarArchivo(id, buf) {
  if (!usaSQL) return fs.promises.writeFile(path.join(UPLOADS, id), buf);
  await pool.request().input('i', sql.NVarChar(100), id).input('d', sql.VarBinary(sql.MAX), buf)
    .query('INSERT INTO dbo.adjuntos (id, datos) VALUES (@i, @d)');
}
async function leerArchivo(id) { // Buffer, o null si no existe
  if (!usaSQL) return fs.promises.readFile(path.join(UPLOADS, id)).catch(() => null);
  const r = await pool.request().input('i', sql.NVarChar(100), id).query('SELECT datos FROM dbo.adjuntos WHERE id = @i');
  return r.recordset[0]?.datos || null;
}
function borrarArchivo(id) {
  if (!usaSQL) return fs.promises.rm(path.join(UPLOADS, id), { force: true }).catch(() => {});
  return encolar(() => pool.request().input('i', sql.NVarChar(100), id).query('DELETE FROM dbo.adjuntos WHERE id = @i'));
}

// Al cerrar el servidor (por ejemplo, al reiniciar en Azure) se esperan las escrituras pendientes
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { if (usaSQL) cola.finally(() => process.exit(0)); else process.exit(0); });

module.exports = { init, usaSQL, collection, save, bitacoraAdd, bitacoraMem, guardarArchivo, leerArchivo, borrarArchivo, DATA, UPLOADS };
