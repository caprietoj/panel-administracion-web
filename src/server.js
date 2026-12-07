// Servidor principal: panel de administración + API + endpoints públicos de kill-switch/suspensión.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* sin .env */ }
process.env.TZ = process.env.TZ || 'America/Bogota';

const express = require('express');
const { db, getConfig, setConfig, log, ENTIDADES_PAGO, TIPOS_CUENTA } = require('./db');
const fact = require('./facturacion');
const bloqueo = require('./bloqueo');
const { renderCuentaCobro, esc } = require('./cuentaCobro');

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

const PUERTO = Number(process.env.PUERTO || 3000);
const SECRETO = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_USUARIO = process.env.ADMIN_USUARIO || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'cambiar-esta-clave';
if (!process.env.ADMIN_PASSWORD) console.warn('⚠  ADMIN_PASSWORD no definido: usando la clave inicial por defecto. Cámbiala en .env o desde el panel.');

// ---------- Página de suspensión (también para dominios redirigidos por Cloudflare) ----------
function paginaSuspension() {
  const cfg = getConfig();
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sitio suspendido</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f3ef;font-family:system-ui,sans-serif;color:#222}
.c{max-width:520px;padding:40px;text-align:center}.i{font-size:44px}h1{font-size:24px;margin:12px 0}p{color:#555;line-height:1.6}</style></head>
<body><div class="c"><div class="i">⏸</div><h1>Sitio temporalmente suspendido</h1><p>${esc(cfg.mensaje_suspension)}</p>
${cfg.emisor_email ? `<p><small>${esc(cfg.emisor_email)}</small></p>` : ''}</div></body></html>`;
}

const PANEL_HOST = (process.env.PANEL_HOST || '').toLowerCase();
app.use((req, res, next) => {
  // Cualquier dominio que no sea el del panel (p.ej. un cliente redirigido por DNS) ve la página de suspensión.
  if (PANEL_HOST && req.hostname && req.hostname.toLowerCase() !== PANEL_HOST && !req.path.startsWith('/api/estado') && !req.path.startsWith('/ks/')) {
    return res.status(503).set('Retry-After', '86400').send(paginaSuspension());
  }
  next();
});

app.get('/suspendido', (req, res) => res.status(503).send(paginaSuspension()));

// ---------- Kill-switch público (consultado por los sitios de los clientes) ----------
function estadoPorToken(token) {
  const c = db.prepare('SELECT id, estado, web_metodo FROM contratos WHERE token = ?').get(token);
  if (!c) return null;
  return { activo: !(c.estado === 'suspendido' || c.estado === 'cancelado'), estado: c.estado };
}

app.get('/api/estado/:token', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
  const e = estadoPorToken(req.params.token);
  if (!e) return res.status(404).json({ error: 'token inválido' });
  res.json({ ...e, mensaje: e.activo ? '' : getConfig().mensaje_suspension, url_suspension: `${req.protocol}://${req.get('host')}/suspendido` });
});

app.get('/ks/:token.js', (req, res) => {
  res.type('application/javascript').set('Cache-Control', 'no-store').set('Access-Control-Allow-Origin', '*');
  const e = estadoPorToken(req.params.token);
  if (!e || e.activo) return res.send('/* ok */');
  const html = JSON.stringify(paginaSuspension());
  res.send(`(function(){document.open();document.write(${html});document.close();})();`);
});

// ---------- Autenticación ----------
function firmar(payload) {
  const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const h = crypto.createHmac('sha256', SECRETO).update(b).digest('base64url');
  return `${b}.${h}`;
}
function verificar(token) {
  if (!token) return null;
  const [b, h] = token.split('.');
  if (!b || !h) return null;
  const esperado = crypto.createHmac('sha256', SECRETO).update(b).digest('base64url');
  if (esperado.length !== h.length || !crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(h))) return null;
  const p = JSON.parse(Buffer.from(b, 'base64url').toString());
  // Al cambiar la contraseña sube la versión y se cierran las demás sesiones
  return p.exp > Date.now() && (p.v ?? 0) === versionSesion() ? p : null;
}
// ---------- Contraseña del administrador ----------
// La primera clave sale de ADMIN_PASSWORD (.env). Al cambiarla desde el panel se guarda
// como hash scrypt en la tabla "seguridad" y desde ahí manda sobre la del .env.
const seg = {
  get: (k) => db.prepare('SELECT valor FROM seguridad WHERE clave = ?').get(k)?.valor ?? null,
  set: (k, v) => db.prepare('INSERT INTO seguridad (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor').run(k, String(v)),
};
if (String(process.env.RESTABLECER_CLAVE) === 'true') {
  db.prepare("DELETE FROM seguridad WHERE clave = 'password_hash'").run();
  seg.set('version_sesion', Number(seg.get('version_sesion') || 0) + 1);
  console.warn('⚠  RESTABLECER_CLAVE=true: se volvió a la clave de ADMIN_PASSWORD. Quita esa variable del .env.');
}
function hashClave(clave) {
  const sal = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(clave), sal, 64);
  return `scrypt$${sal.toString('base64')}$${h.toString('base64')}`;
}
function claveCorrecta(clave) {
  const guardado = seg.get('password_hash');
  if (!guardado) return igualSeguro(clave, ADMIN_PASSWORD);
  const [, sal, h] = guardado.split('$');
  const esperado = Buffer.from(h, 'base64');
  const calculado = crypto.scryptSync(String(clave ?? ''), Buffer.from(sal, 'base64'), esperado.length);
  return crypto.timingSafeEqual(esperado, calculado);
}
const versionSesion = () => Number(seg.get('version_sesion') || 0);
function emitirSesion(req, res) {
  const token = firmar({ u: ADMIN_USUARIO, v: versionSesion(), exp: Date.now() + 7 * 864e5 });
  res.set('Set-Cookie', `sesion=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${7 * 86400}${req.secure ? '; Secure' : ''}`);
}

function cookie(req, nombre) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(nombre + '='));
  return m ? decodeURIComponent(m.slice(nombre.length + 1)) : null;
}
function igualSeguro(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const intentos = new Map();
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const i = intentos.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - i.t > 15 * 60e3) { i.n = 0; i.t = Date.now(); }
  if (i.n >= 10) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const { usuario, password } = req.body || {};
  if (igualSeguro(usuario, ADMIN_USUARIO) && claveCorrecta(password)) {
    intentos.delete(ip);
    emitirSesion(req, res);
    return res.json({ ok: true });
  }
  i.n++; intentos.set(ip, i);
  res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
});
app.post('/api/logout', (req, res) => {
  res.set('Set-Cookie', 'sesion=; HttpOnly; Path=/; Max-Age=0').json({ ok: true });
});

function auth(req, res, next) {
  if (verificar(cookie(req, 'sesion'))) return next();
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'No autenticado' });
  res.redirect('/');
}

const api = express.Router();
api.use(auth);
// Captura errores síncronos y asíncronos y responde JSON con el mensaje
const h = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));

// ---------- Sistema y resumen ----------
api.get('/sesion', (req, res) => res.json({ ok: true, usuario: ADMIN_USUARIO }));

api.post('/password', h((req, res) => {
  const { actual, nueva, confirmar } = req.body || {};
  const ip = req.ip;
  const i = intentos.get(ip) || { n: 0, t: Date.now() };
  if (i.n >= 10 && Date.now() - i.t < 15 * 60e3) throw new Error('Demasiados intentos. Espera 15 minutos.');
  if (!claveCorrecta(actual)) { i.n++; intentos.set(ip, i); throw new Error('La contraseña actual no es correcta'); }
  if (!nueva || String(nueva).length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres');
  if (nueva !== confirmar) throw new Error('La confirmación no coincide con la nueva contraseña');
  if (nueva === actual) throw new Error('La nueva contraseña debe ser distinta de la actual');
  seg.set('password_hash', hashClave(nueva));
  seg.set('version_sesion', versionSesion() + 1);
  log(null, 'seguridad', 'Contraseña del administrador cambiada (se cerraron las demás sesiones)');
  emitirSesion(req, res); // esta sesión sigue abierta
  res.json({ ok: true });
}));

api.get('/sistema', (req, res) => res.json({
  hoy: fact.hoy(),
  simulacion: String(process.env.MODO_SIMULACION ?? 'true') === 'true',
  smtp: !!process.env.SMTP_HOST,
  google: !!process.env.GOOGLE_SERVICE_ACCOUNT_FILE && fs.existsSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE),
  google_reseller: !!process.env.GOOGLE_RESELLER_ADMIN,
  cloudflare: !!process.env.CLOUDFLARE_API_TOKEN,
  whm: !!process.env.WHM_HOST,
  entidades_pago: ENTIDADES_PAGO,
  tipos_cuenta: TIPOS_CUENTA,
  url_publica: process.env.URL_PUBLICA || `${req.protocol}://${req.get('host')}`,
}));

api.get('/resumen', (req, res) => {
  const mes = fact.hoy().slice(0, 7);
  const q = (sql, ...a) => db.prepare(sql).get(...a);
  res.json({
    contratos_activos: q("SELECT COUNT(*) n FROM contratos WHERE estado='activo'").n,
    contratos_suspendidos: q("SELECT COUNT(*) n FROM contratos WHERE estado='suspendido'").n,
    ingreso_mensual: q("SELECT COALESCE(SUM(valor_mensual),0) v FROM contratos WHERE estado!='cancelado'").v,
    facturado_mes: q("SELECT COALESCE(SUM(valor),0) v FROM facturas WHERE periodo=? AND estado!='anulada'", mes).v,
    recaudado_mes: q("SELECT COALESCE(SUM(p.valor),0) v FROM pagos p WHERE substr(p.fecha,1,7)=?", mes).v,
    por_cobrar: q("SELECT COALESCE(SUM(f.valor - COALESCE((SELECT SUM(valor) FROM pagos WHERE factura_id=f.id),0)),0) v FROM facturas f WHERE estado IN ('pendiente','vencida')").v,
    vencido: q("SELECT COALESCE(SUM(f.valor - COALESCE((SELECT SUM(valor) FROM pagos WHERE factura_id=f.id),0)),0) v FROM facturas f WHERE estado='vencida'").v,
    contratos_vigentes: q("SELECT COUNT(*) n FROM contratos WHERE estado!='cancelado'").n,
    cuentas_por_cobrar: q("SELECT COUNT(*) n FROM facturas WHERE estado IN ('pendiente','vencida')").n,
    cuentas_vencidas: q("SELECT COUNT(*) n FROM facturas WHERE estado='vencida'").n,
    actividad: db.prepare(`SELECT e.tipo, e.detalle, e.fecha, e.contrato_id, cl.nombre cliente FROM eventos e
      LEFT JOIN contratos c ON c.id=e.contrato_id LEFT JOIN clientes cl ON cl.id=c.cliente_id
      WHERE e.tipo NOT IN ('ciclo','correo') ORDER BY e.id DESC LIMIT 7`).all(),
    proximos_vencimientos: db.prepare(`SELECT f.id, f.numero, f.valor, f.fecha_vencimiento, f.estado, f.contrato_id, cl.nombre cliente, c.dominio,
      f.valor - COALESCE((SELECT SUM(valor) FROM pagos WHERE factura_id=f.id),0) saldo
      FROM facturas f JOIN contratos c ON c.id=f.contrato_id JOIN clientes cl ON cl.id=c.cliente_id
      WHERE f.estado IN ('pendiente','vencida') ORDER BY f.fecha_vencimiento LIMIT 8`).all(),
    historico: db.prepare(`SELECT periodo, SUM(valor) facturado,
      SUM(COALESCE((SELECT SUM(valor) FROM pagos WHERE factura_id=f.id),0)) recaudado
      FROM facturas f WHERE estado!='anulada' GROUP BY periodo ORDER BY periodo DESC LIMIT 6`).all().reverse(),
  });
});

api.post('/ciclo', h(async (req, res) => res.json(await fact.ejecutarCiclo())));

// ---------- Clientes ----------
const CAMPOS_CLIENTE = ['nombre', 'documento', 'email', 'telefono', 'direccion', 'ciudad'];
api.get('/clientes', (req, res) => res.json(db.prepare(`SELECT cl.*,
  (SELECT COUNT(*) FROM contratos WHERE cliente_id=cl.id AND estado!='cancelado') contratos
  FROM clientes cl ORDER BY nombre`).all()));
api.post('/clientes', h((req, res) => {
  if (!req.body.nombre) throw new Error('El nombre es obligatorio');
  const v = CAMPOS_CLIENTE.map((k) => req.body[k] ?? null);
  const r = db.prepare(`INSERT INTO clientes (${CAMPOS_CLIENTE.join(',')}) VALUES (${CAMPOS_CLIENTE.map(() => '?').join(',')})`).run(...v);
  res.json({ id: Number(r.lastInsertRowid) });
}));
api.put('/clientes/:id', h((req, res) => {
  const v = CAMPOS_CLIENTE.map((k) => req.body[k] ?? null);
  db.prepare(`UPDATE clientes SET ${CAMPOS_CLIENTE.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...v, req.params.id);
  res.json({ ok: true });
}));
api.delete('/clientes/:id', h((req, res) => {
  const n = db.prepare("SELECT COUNT(*) n FROM contratos WHERE cliente_id=? AND estado!='cancelado'").get(req.params.id).n;
  if (n) throw new Error('El cliente tiene contratos vigentes. Cancélalos primero.');
  db.prepare('DELETE FROM clientes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- Contratos ----------
const CAMPOS_CONTRATO = ['cliente_id', 'servicio', 'dominio', 'valor_mensual', 'dia_facturacion', 'dias_plazo', 'fecha_inicio', 'fecha_fin',
  'auto_bloqueo', 'web_metodo', 'cf_zone_id', 'whm_usuario', 'gw_metodo', 'gw_dominio', 'gw_admin_email', 'gw_excluir_admin',
  'gw_customer_id', 'gw_subscription_id', 'notas'];
function limpiarContrato(b) {
  const o = {};
  for (const k of CAMPOS_CONTRATO) o[k] = b[k] === '' ? null : (b[k] ?? null);
  if (!o.cliente_id) throw new Error('Selecciona un cliente');
  if (!o.servicio) throw new Error('Describe el servicio');
  if (!o.fecha_inicio) throw new Error('La fecha de inicio es obligatoria');
  o.valor_mensual = Number(o.valor_mensual || 0);
  o.dia_facturacion = Math.min(28, Math.max(1, Number(o.dia_facturacion || 1)));
  o.dias_plazo = Math.max(0, Number(o.dias_plazo ?? 5));
  o.auto_bloqueo = o.auto_bloqueo ? 1 : 0;
  o.gw_excluir_admin = o.gw_excluir_admin ? 1 : 0;
  o.web_metodo = o.web_metodo || 'killswitch';
  o.gw_metodo = o.gw_metodo || 'ninguno';
  if (o.dominio) o.dominio = o.dominio.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return o;
}
const SQL_CONTRATOS = `SELECT c.*, cl.nombre cliente_nombre, cl.email cliente_email,
  (SELECT COUNT(*) FROM facturas WHERE contrato_id=c.id AND estado='vencida') vencidas,
  (SELECT COUNT(*) FROM facturas WHERE contrato_id=c.id AND estado='pendiente') pendientes
  FROM contratos c JOIN clientes cl ON cl.id=c.cliente_id`;
api.get('/contratos', (req, res) => res.json(db.prepare(`${SQL_CONTRATOS} ORDER BY c.estado='cancelado', cl.nombre`).all()));
api.get('/contratos/:id', (req, res) => res.json(db.prepare(`${SQL_CONTRATOS} WHERE c.id=?`).get(req.params.id)));
api.post('/contratos', h(async (req, res) => {
  const o = limpiarContrato(req.body);
  const token = crypto.randomBytes(18).toString('base64url');
  const r = db.prepare(`INSERT INTO contratos (${CAMPOS_CONTRATO.join(',')}, token) VALUES (${CAMPOS_CONTRATO.map(() => '?').join(',')}, ?)`)
    .run(...CAMPOS_CONTRATO.map((k) => o[k]), token);
  const id = Number(r.lastInsertRowid);
  log(id, 'contrato', `Creado: ${o.servicio} (${o.dominio || 'sin dominio'})`);
  await fact.ejecutarCiclo(); // genera la cuenta de cobro si ya corresponde
  res.json({ id });
}));
api.put('/contratos/:id', h((req, res) => {
  const o = limpiarContrato(req.body);
  db.prepare(`UPDATE contratos SET ${CAMPOS_CONTRATO.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...CAMPOS_CONTRATO.map((k) => o[k]), req.params.id);
  log(Number(req.params.id), 'contrato', 'Datos actualizados');
  res.json({ ok: true });
}));
api.post('/contratos/:id/suspender', h(async (req, res) => {
  res.json(await bloqueo.suspender(Number(req.params.id), { motivo: req.body.motivo || 'Suspensión manual', manual: true }));
}));
api.post('/contratos/:id/reactivar', h(async (req, res) => {
  res.json(await bloqueo.reactivar(Number(req.params.id), { motivo: req.body.motivo || 'Reactivación manual' }));
}));
api.post('/contratos/:id/cancelar', h(async (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE contratos SET estado='cancelado' WHERE id=?").run(id);
  log(id, 'cancelado', 'Contrato cancelado (no se generan más cuentas de cobro)');
  res.json({ ok: true });
}));
api.post('/contratos/:id/regenerar-token', h((req, res) => {
  db.prepare('UPDATE contratos SET token=? WHERE id=?').run(crypto.randomBytes(18).toString('base64url'), req.params.id);
  res.json({ ok: true });
}));
api.post('/contratos/:id/facturar', h(async (req, res) => {
  const c = db.prepare('SELECT * FROM contratos WHERE id=?').get(req.params.id);
  const periodo = req.body.periodo || fact.hoy().slice(0, 7);
  const f = fact.crearFactura(c, periodo, fact.hoy());
  if (!f) throw new Error(`Ya existe una cuenta de cobro para ${periodo}`);
  await fact.enviarFactura(f.id);
  res.json(f);
}));

// ---------- Facturas y pagos ----------
api.get('/facturas', (req, res) => {
  const cond = []; const args = [];
  if (req.query.estado) { cond.push('f.estado=?'); args.push(req.query.estado); }
  if (req.query.contrato_id) { cond.push('f.contrato_id=?'); args.push(req.query.contrato_id); }
  res.json(db.prepare(`SELECT f.*, c.dominio, c.servicio, cl.nombre cliente_nombre,
    COALESCE((SELECT SUM(valor) FROM pagos WHERE factura_id=f.id),0) pagado
    FROM facturas f JOIN contratos c ON c.id=f.contrato_id JOIN clientes cl ON cl.id=c.cliente_id
    ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY f.fecha_emision DESC, f.id DESC LIMIT 500`).all(...args));
});
api.get('/facturas/:id/pagos', (req, res) => res.json(db.prepare('SELECT * FROM pagos WHERE factura_id=? ORDER BY fecha').all(req.params.id)));
api.post('/facturas/:id/pagos', h(async (req, res) => res.json(await fact.registrarPago(Number(req.params.id), req.body))));
api.delete('/pagos/:id', h(async (req, res) => {
  const p = db.prepare('SELECT * FROM pagos WHERE id=?').get(req.params.id);
  if (!p) throw new Error('Pago no existe');
  db.prepare('DELETE FROM pagos WHERE id=?').run(p.id);
  const f = fact.actualizarEstadoFactura(p.factura_id);
  log(f.contrato_id, 'pago', `Pago eliminado de ${f.numero}`);
  await fact.evaluarContrato(f.contrato_id);
  res.json({ ok: true });
}));
api.post('/facturas/:id/anular', h(async (req, res) => {
  const f = fact.facturaCompleta(req.params.id);
  db.prepare("UPDATE facturas SET estado='anulada' WHERE id=?").run(f.id);
  log(f.contrato_id, 'anulada', `Factura ${f.numero} anulada`);
  await fact.evaluarContrato(f.contrato_id);
  res.json({ ok: true });
}));
api.post('/facturas/:id/enviar', h(async (req, res) => {
  const ok = await fact.enviarFactura(Number(req.params.id));
  if (!ok) throw new Error('No se pudo enviar (revisa SMTP y el email del cliente en el Registro)');
  res.json({ ok });
}));

// ---------- Registro y configuración ----------
api.get('/eventos', (req, res) => res.json(db.prepare(`SELECT e.*, c.dominio, cl.nombre cliente_nombre FROM eventos e
  LEFT JOIN contratos c ON c.id=e.contrato_id LEFT JOIN clientes cl ON cl.id=c.cliente_id
  ${req.query.contrato_id ? 'WHERE e.contrato_id=?' : ''} ORDER BY e.id DESC LIMIT 300`).all(...(req.query.contrato_id ? [req.query.contrato_id] : []))));
api.get('/config', (req, res) => res.json(getConfig()));
api.put('/config', h((req, res) => { setConfig(req.body); res.json(getConfig()); }));

app.use('/api', api);

// Cuenta de cobro imprimible
app.get('/facturas/:id', auth, (req, res) => {
  const f = fact.facturaCompleta(req.params.id);
  if (!f) return res.status(404).send('No existe');
  res.send(renderCuentaCobro(f, getConfig()));
});

app.use('/snippets', auth, express.static(path.join(__dirname, '..', 'snippets')));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Errores no controlados: mensaje genérico, sin detalles internos
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.status === 400 ? 'Solicitud inválida' : 'Error interno del servidor' });
});

// ---------- Programador ----------
const INTERVALO_MIN = Number(process.env.INTERVALO_CICLO_MIN || 60);
async function ciclo() {
  try { await fact.ejecutarCiclo(); } catch (e) { log(null, 'error', `Ciclo: ${e.message}`); }
}

if (require.main === module) {
  app.listen(PUERTO, () => {
    console.log(`Gestor de contratos en http://localhost:${PUERTO}  (simulación: ${process.env.MODO_SIMULACION ?? 'true'})`);
    setTimeout(ciclo, 3000);
    setInterval(ciclo, INTERVALO_MIN * 60e3);
  });
}

module.exports = app;
