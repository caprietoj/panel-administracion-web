// Lógica de facturación mensual, vencimientos, recordatorios y bloqueo automático.
const { db, getConfig, log, tx, cuentasPago, textoCuenta } = require('./db');
const bloqueo = require('./bloqueo');
const correo = require('./correo');
const { renderCuentaCobro, moneda, fechaLarga } = require('./cuentaCobro');

const pad = (n) => String(n).padStart(2, '0');
function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
/** Fecha de hoy (YYYY-MM-DD) en la zona horaria configurada. FECHA_HOY permite simular otra fecha en pruebas. */
function hoy() { return process.env.FECHA_HOY || iso(new Date()); }
function sumarDias(fecha, dias) {
  const [y, m, d] = fecha.split('-').map(Number);
  return iso(new Date(y, m - 1, d + Number(dias)));
}
function diasEntre(a, b) {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

function htmlMediosPago(cfg) {
  const lista = cuentasPago(cfg);
  if (!lista.length) return '';
  return `<p><b>Puedes pagar por:</b></p><ul>${lista.map((c) => `<li>${textoCuenta(c)}</li>`).join('')}</ul>`;
}

function facturaCompleta(id) {
  return db.prepare(`
    SELECT f.*, c.servicio, c.dominio, c.cliente_id, cl.nombre AS cliente_nombre, cl.documento AS cliente_documento,
           cl.email AS cliente_email, cl.telefono AS cliente_telefono, cl.direccion AS cliente_direccion, cl.ciudad AS cliente_ciudad,
           COALESCE((SELECT SUM(valor) FROM pagos p WHERE p.factura_id = f.id), 0) AS pagado
    FROM facturas f JOIN contratos c ON c.id = f.contrato_id JOIN clientes cl ON cl.id = c.cliente_id
    WHERE f.id = ?`).get(id);
}

function siguienteNumero(cfg, fecha) {
  const anio = fecha.slice(0, 4);
  const prefijo = `${cfg.prefijo_factura || 'CC'}-${anio}-`;
  const ult = db.prepare('SELECT numero FROM facturas WHERE numero LIKE ? ORDER BY numero DESC LIMIT 1').get(`${prefijo}%`);
  const n = ult ? Number(ult.numero.slice(prefijo.length)) + 1 : 1;
  return `${prefijo}${String(n).padStart(4, '0')}`;
}

/** Crea la cuenta de cobro de un contrato para un periodo (YYYY-MM). Devuelve la factura o null si ya existe. */
function crearFactura(contrato, periodo, emisionFija) {
  const existe = db.prepare('SELECT id FROM facturas WHERE contrato_id = ? AND periodo = ?').get(contrato.id, periodo);
  if (existe) return null;
  const cfg = getConfig();
  const dia = Math.min(Math.max(contrato.dia_facturacion, 1), 28);
  const emision = emisionFija || `${periodo}-${pad(dia)}`;
  const vencimiento = sumarDias(emision, contrato.dias_plazo);
  const [y, m] = periodo.split('-');
  const concepto = `${contrato.servicio} — mensualidad ${['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][Number(m) - 1]} ${y}`;
  const id = tx(() => {
    const numero = siguienteNumero(cfg, emision);
    const r = db.prepare(`INSERT INTO facturas (numero, contrato_id, periodo, concepto, valor, fecha_emision, fecha_vencimiento)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(numero, contrato.id, periodo, concepto, contrato.valor_mensual, emision, vencimiento);
    return Number(r.lastInsertRowid);
  });
  const f = facturaCompleta(id);
  log(contrato.id, 'factura', `Generada ${f.numero} por ${moneda(f.valor, cfg.moneda)} (vence ${f.fecha_vencimiento})`);
  return f;
}

async function enviarFactura(id) {
  const f = facturaCompleta(id);
  const cfg = getConfig();
  const ok = await correo.enviar({
    para: f.cliente_email,
    asunto: `Cuenta de cobro ${f.numero} — ${cfg.emisor_nombre}`,
    html: renderCuentaCobro(f, cfg, { paraCorreo: true }),
    contrato_id: f.contrato_id,
  });
  if (ok) db.prepare("UPDATE facturas SET enviada_en = datetime('now','localtime') WHERE id = ?").run(id);
  return ok;
}

/** Periodos (YYYY-MM) que le corresponden a un contrato hasta hoy. */
function periodosPendientes(c) {
  const h = hoy();
  const desde = [c.fecha_inicio, (c.creado_en || h).slice(0, 10)].sort().pop(); // no factura meses anteriores a su registro
  const res = [];
  let [y, m] = desde.split('-').map(Number);
  const [hy, hm] = h.split('-').map(Number);
  while (y < hy || (y === hy && m <= hm)) {
    const periodo = `${y}-${pad(m)}`;
    const emision = `${periodo}-${pad(Math.min(Math.max(c.dia_facturacion, 1), 28))}`;
    // Si el contrato se registró después del día de facturación de ese mes, se emite el día de registro
    const efectiva = emision < desde ? desde : emision;
    const dentroFin = !c.fecha_fin || efectiva <= c.fecha_fin;
    if (efectiva <= h && dentroFin) res.push({ periodo, emision: efectiva });
    m++; if (m > 12) { m = 1; y++; }
  }
  return res;
}

/** Recalcula el estado de una factura según sus pagos. */
function actualizarEstadoFactura(id) {
  const f = facturaCompleta(id);
  if (!f || f.estado === 'anulada') return f;
  let estado;
  if (f.pagado >= f.valor - 0.5) estado = 'pagada';
  else if (f.fecha_vencimiento < hoy()) estado = 'vencida';
  else estado = 'pendiente';
  if (estado !== f.estado) {
    db.prepare('UPDATE facturas SET estado = ?, pagada_en = ? WHERE id = ?')
      .run(estado, estado === 'pagada' ? hoy() : null, id);
    if (estado === 'pagada') log(f.contrato_id, 'pagada', `Factura ${f.numero} pagada`);
    if (estado === 'vencida') log(f.contrato_id, 'vencida', `Factura ${f.numero} venció el ${f.fecha_vencimiento} sin pago completo`);
  }
  return facturaCompleta(id);
}

/** Decide si un contrato debe estar bloqueado o activo según sus facturas vencidas. */
async function evaluarContrato(contrato_id) {
  const c = db.prepare('SELECT * FROM contratos WHERE id = ?').get(contrato_id);
  if (!c || c.estado === 'cancelado') return;
  const vencidas = db.prepare("SELECT numero FROM facturas WHERE contrato_id = ? AND estado = 'vencida'").all(contrato_id);
  if (vencidas.length && c.estado === 'activo' && c.auto_bloqueo) {
    await bloqueo.suspender(c.id, { motivo: `Falta de pago: ${vencidas.map((v) => v.numero).join(', ')}` });
    const cl = db.prepare('SELECT * FROM clientes WHERE id = ?').get(c.cliente_id);
    const cfg = getConfig();
    await correo.enviar({
      para: cl.email, contrato_id: c.id,
      asunto: `Servicios suspendidos por falta de pago — ${c.dominio || c.servicio}`,
      html: `<p>Hola ${cl.nombre},</p><p>Tus servicios (${c.dominio || c.servicio}${c.gw_metodo !== 'ninguno' ? ' y correo corporativo' : ''}) fueron suspendidos porque no registramos el pago de: <b>${vencidas.map((v) => v.numero).join(', ')}</b>.</p><p>Al confirmar el pago se reactivan automáticamente.</p>${htmlMediosPago(cfg)}<p>${cfg.emisor_nombre}</p>`,
    });
  } else if (!vencidas.length && c.estado === 'suspendido') {
    const datos = JSON.parse(c.bloqueo_datos || '{}');
    if (!datos.manual) await bloqueo.reactivar(c.id, { motivo: 'Sin facturas vencidas (pago registrado)' });
  }
}

/** Proceso diario/horario: genera cuentas de cobro, envía recordatorios, marca vencidas y bloquea/reactiva. */
let corriendo = false;
async function ejecutarCiclo() {
  if (corriendo) return { omitido: true };
  corriendo = true;
  const resumen = { generadas: 0, recordatorios: 0, suspendidos: 0, reactivados: 0 };
  try {
    const cfg = getConfig();
    // 1. Generar facturas del periodo
    const contratos = db.prepare("SELECT * FROM contratos WHERE estado != 'cancelado'").all();
    for (const c of contratos) {
      for (const { periodo, emision } of periodosPendientes(c)) {
        const f = crearFactura(c, periodo, emision);
        if (f) { resumen.generadas++; await enviarFactura(f.id); }
      }
    }
    // 2. Recordatorios antes del vencimiento
    const diasAviso = Number(cfg.dias_aviso_previo || 0);
    if (diasAviso > 0) {
      const porVencer = db.prepare("SELECT id FROM facturas WHERE estado = 'pendiente' AND recordatorio_en IS NULL AND fecha_vencimiento <= ?").all(sumarDias(hoy(), diasAviso));
      for (const { id } of porVencer) {
        const f = facturaCompleta(id);
        if (f.fecha_vencimiento < hoy()) continue;
        await correo.enviar({
          para: f.cliente_email, contrato_id: f.contrato_id,
          asunto: `Recordatorio: ${f.numero} vence el ${fechaLarga(f.fecha_vencimiento)}`,
          html: `<p>Hola ${f.cliente_nombre},</p><p>Te recordamos que la cuenta de cobro <b>${f.numero}</b> por <b>${moneda(f.valor - f.pagado, cfg.moneda)}</b> vence el <b>${fechaLarga(f.fecha_vencimiento)}</b> (en ${diasEntre(hoy(), f.fecha_vencimiento)} días). Si no se registra el pago, el sitio web y los correos se suspenderán automáticamente.</p>${htmlMediosPago(cfg)}`,
        });
        db.prepare("UPDATE facturas SET recordatorio_en = datetime('now','localtime') WHERE id = ?").run(id);
        resumen.recordatorios++;
      }
    }
    // 3. Actualizar estados de facturas
    for (const { id } of db.prepare("SELECT id FROM facturas WHERE estado IN ('pendiente','vencida')").all()) actualizarEstadoFactura(id);
    // 4. Bloquear / reactivar
    for (const c of db.prepare("SELECT id, estado FROM contratos WHERE estado != 'cancelado'").all()) {
      await evaluarContrato(c.id);
      const nuevo = db.prepare('SELECT estado FROM contratos WHERE id = ?').get(c.id).estado;
      if (c.estado === 'activo' && nuevo === 'suspendido') resumen.suspendidos++;
      if (c.estado === 'suspendido' && nuevo === 'activo') resumen.reactivados++;
    }
    log(null, 'ciclo', `Ciclo ${hoy()}: ${resumen.generadas} facturas, ${resumen.recordatorios} recordatorios, ${resumen.suspendidos} suspendidos, ${resumen.reactivados} reactivados`);
  } finally { corriendo = false; }
  return resumen;
}

async function registrarPago(factura_id, { fecha, valor, metodo, referencia }) {
  const f = facturaCompleta(factura_id);
  if (!f) throw new Error('Factura no existe');
  if (f.estado === 'anulada') throw new Error('La factura está anulada');
  const monto = Number(valor || (f.valor - f.pagado));
  if (!(monto > 0)) throw new Error('Valor inválido');
  db.prepare('INSERT INTO pagos (factura_id, fecha, valor, metodo, referencia) VALUES (?, ?, ?, ?, ?)')
    .run(factura_id, fecha || hoy(), monto, metodo || '', referencia || '');
  log(f.contrato_id, 'pago', `Pago de ${moneda(monto, getConfig().moneda)} a ${f.numero}${referencia ? ` (ref. ${referencia})` : ''}`);
  actualizarEstadoFactura(factura_id);
  await evaluarContrato(f.contrato_id); // reactiva al instante si ya no debe nada
  return facturaCompleta(factura_id);
}

module.exports = { hoy, sumarDias, diasEntre, crearFactura, enviarFactura, facturaCompleta, ejecutarCiclo, registrarPago, actualizarEstadoFactura, evaluarContrato };
