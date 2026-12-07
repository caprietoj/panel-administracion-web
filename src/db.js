// Base de datos SQLite integrada en Node (node:sqlite) — sin dependencias nativas.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'gestor.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  documento TEXT,            -- NIT o C.C.
  email TEXT,
  telefono TEXT,
  direccion TEXT,
  ciudad TEXT,
  creado_en TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS contratos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  servicio TEXT NOT NULL,                 -- p.ej. "Hosting + mantenimiento sitio web"
  dominio TEXT,                           -- dominio del sitio web
  valor_mensual REAL NOT NULL DEFAULT 0,
  dia_facturacion INTEGER NOT NULL DEFAULT 1,   -- 1..28
  dias_plazo INTEGER NOT NULL DEFAULT 5,        -- días para pagar antes del bloqueo
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT,
  estado TEXT NOT NULL DEFAULT 'activo',  -- activo | suspendido | cancelado
  auto_bloqueo INTEGER NOT NULL DEFAULT 1,
  token TEXT NOT NULL UNIQUE,             -- token del kill-switch del sitio
  -- Bloqueo del sitio web
  web_metodo TEXT NOT NULL DEFAULT 'killswitch', -- ninguno | killswitch | cloudflare | whm
  cf_zone_id TEXT,
  whm_usuario TEXT,
  -- Bloqueo de Google Workspace
  gw_metodo TEXT NOT NULL DEFAULT 'ninguno',     -- ninguno | directory | reseller
  gw_dominio TEXT,
  gw_admin_email TEXT,                    -- superadmin a suplantar (Directory API)
  gw_excluir_admin INTEGER NOT NULL DEFAULT 1,
  gw_customer_id TEXT,                    -- Reseller API
  gw_subscription_id TEXT,                -- Reseller API
  bloqueo_datos TEXT,                     -- JSON con lo necesario para revertir
  notas TEXT,
  creado_en TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS facturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  contrato_id INTEGER NOT NULL REFERENCES contratos(id) ON DELETE CASCADE,
  periodo TEXT NOT NULL,                  -- YYYY-MM
  concepto TEXT NOT NULL,
  valor REAL NOT NULL,
  fecha_emision TEXT NOT NULL,
  fecha_vencimiento TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | vencida | pagada | anulada
  pagada_en TEXT,
  enviada_en TEXT,
  recordatorio_en TEXT,
  UNIQUE (contrato_id, periodo)
);

CREATE TABLE IF NOT EXISTS pagos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  factura_id INTEGER NOT NULL REFERENCES facturas(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL,
  valor REAL NOT NULL,
  metodo TEXT,
  referencia TEXT,
  creado_en TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contrato_id INTEGER,
  tipo TEXT NOT NULL,
  detalle TEXT,
  fecha TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT
);
`);

const CONFIG_DEFECTO = {
  emisor_nombre: 'Tu Nombre o Empresa',
  emisor_documento: 'C.C. / NIT 000.000.000-0',
  emisor_direccion: '',
  emisor_ciudad: 'Bogotá D.C.',
  emisor_telefono: '',
  emisor_email: '',
  banco: 'Bancolombia',
  tipo_cuenta: 'Ahorros',
  numero_cuenta: '000-000000-00',
  titular_cuenta: '',
  prefijo_factura: 'CC',
  moneda: 'COP',
  nota_legal: 'No soy responsable de IVA. No estoy obligado a facturar electrónicamente (Art. 616-2 E.T.).',
  dias_aviso_previo: '3',
  mensaje_suspension: 'Este sitio web se encuentra temporalmente suspendido. Si eres el propietario, comunícate con tu proveedor para restablecer el servicio.',
};

for (const [clave, valor] of Object.entries(CONFIG_DEFECTO)) {
  db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)').run(clave, valor);
}

function getConfig() {
  const filas = db.prepare('SELECT clave, valor FROM config').all();
  return Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
}

function setConfig(obj) {
  const st = db.prepare('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
  for (const [k, v] of Object.entries(obj)) {
    if (k in CONFIG_DEFECTO) st.run(k, String(v ?? ''));
  }
}

function log(contrato_id, tipo, detalle) {
  db.prepare('INSERT INTO eventos (contrato_id, tipo, detalle) VALUES (?, ?, ?)').run(contrato_id ?? null, tipo, detalle ?? '');
  console.log(`[${tipo}]${contrato_id ? ` contrato #${contrato_id}` : ''} ${detalle ?? ''}`);
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, getConfig, setConfig, log, tx };
