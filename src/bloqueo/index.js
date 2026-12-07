const { db, log } = require('../db');
const web = require('./web');
const workspace = require('./workspace');

function obtener(id) {
  const c = db.prepare('SELECT * FROM contratos WHERE id = ?').get(id);
  if (!c) throw new Error(`Contrato ${id} no existe`);
  return c;
}

/** Suspende sitio web + Google Workspace de un contrato. */
async function suspender(id, { motivo = 'Falta de pago', manual = false } = {}) {
  const c = obtener(id);
  if (c.estado === 'suspendido') return { ok: true, yaSuspendido: true };
  const datos = { manual, motivo, fecha: new Date().toISOString() };
  const errores = [];

  try {
    const r = await web.bloquear(c);
    datos.web = r.datos || {};
    log(id, 'bloqueo_web', r.detalle);
  } catch (e) { errores.push(`Web: ${e.message}`); log(id, 'error', `Bloqueo web: ${e.message}`); }

  try {
    const r = await workspace.bloquear(c);
    datos.gw = r.datos || {};
    log(id, 'bloqueo_workspace', r.detalle);
  } catch (e) { errores.push(`Workspace: ${e.message}`); log(id, 'error', `Bloqueo Workspace: ${e.message}`); }

  db.prepare("UPDATE contratos SET estado = 'suspendido', bloqueo_datos = ? WHERE id = ?").run(JSON.stringify(datos), id);
  log(id, 'suspendido', `${motivo}${manual ? ' (manual)' : ''}`);
  return { ok: errores.length === 0, errores };
}

/** Reactiva sitio web + Google Workspace. Si algo falla, el contrato sigue suspendido y se reintenta. */
async function reactivar(id, { motivo = 'Pago recibido' } = {}) {
  const c = obtener(id);
  if (c.estado !== 'suspendido') return { ok: true, yaActivo: true };
  const datos = JSON.parse(c.bloqueo_datos || '{}');
  const errores = [];

  try {
    const r = await web.desbloquear(c, datos.web || {});
    log(id, 'desbloqueo_web', r.detalle);
  } catch (e) { errores.push(`Web: ${e.message}`); log(id, 'error', `Desbloqueo web: ${e.message}`); }

  try {
    const r = await workspace.desbloquear(c, datos.gw || {});
    log(id, 'desbloqueo_workspace', r.detalle);
  } catch (e) { errores.push(`Workspace: ${e.message}`); log(id, 'error', `Desbloqueo Workspace: ${e.message}`); }

  if (errores.length === 0) {
    db.prepare("UPDATE contratos SET estado = 'activo', bloqueo_datos = NULL WHERE id = ?").run(id);
    log(id, 'reactivado', motivo);
  }
  return { ok: errores.length === 0, errores };
}

module.exports = { suspender, reactivar };
