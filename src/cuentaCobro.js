// Genera el HTML imprimible de la cuenta de cobro (se puede guardar como PDF desde el navegador).
const { numeroALetras } = require('./numeroALetras');
const { cuentasPago } = require('./db');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fechaLarga(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${y}`;
}
function moneda(v, cur = 'COP') {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: cur, maximumFractionDigits: cur === 'COP' ? 0 : 2 }).format(v).replace(/\$\s+/, '$');
}
function nombrePeriodo(p) {
  const [y, m] = p.split('-').map(Number);
  return `${MESES[m - 1]} de ${y}`;
}

function rangoPeriodo(p) {
  const [y, m] = p.split('-').map(Number);
  const ultimo = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  return `01/${mm}/${y} – ${ultimo}/${mm}/${y}`;
}

// Estilo: Helvetica/Arial, azul marino #1a3a5c, filas #f0f4f8, total #e8f0f7, bordes #ccc, texto secundario #666.
function renderCuentaCobro(f, cfg, { paraCorreo = false } = {}) {
  const sello = f.estado === 'pagada' ? '<div class="sello pagada">PAGADA</div>'
    : f.estado === 'anulada' ? '<div class="sello anulada">ANULADA</div>' : '';
  const medios = cuentasPago(cfg);
  const lineasEmisor = [cfg.emisor_documento, cfg.emisor_regimen, cfg.emisor_direccion, cfg.emisor_ciudad,
    [cfg.emisor_telefono && `Tel: ${cfg.emisor_telefono}`, cfg.emisor_email].filter(Boolean).join(' · ')].filter(Boolean);
  const lineasCliente = [f.cliente_documento, f.cliente_email && `Email: ${f.cliente_email}`,
    [f.cliente_telefono && `Tel: ${f.cliente_telefono}`, f.cliente_direccion, f.cliente_ciudad].filter(Boolean).join(' · ')].filter(Boolean);
  const total = moneda(f.valor, cfg.moneda);
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Cuenta de cobro ${esc(f.numero)}</title>
<style>
  @page { size: letter; margin: 14mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: Helvetica, Arial, sans-serif; color: #000; font-size: 9.5pt; line-height: 1.45; max-width: 760px; margin: 28px auto; padding: 0 24px; position: relative; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .azul { color: #1a3a5c; }
  .titulo { text-align: center; }
  .titulo h1 { color: #1a3a5c; font-size: 20pt; font-weight: bold; margin: 0; letter-spacing: .01em; }
  .titulo .sub { color: #666; font-size: 8pt; margin-top: 1px; }
  .regla { border: 0; border-top: 2.5px solid #1a3a5c; margin: 12px 0 10px; }
  .meta { display: flex; justify-content: space-between; color: #1a3a5c; font-size: 9.5pt; padding: 0 10px; margin-bottom: 8px; gap: 10px; flex-wrap: wrap; }
  table { width: 100%; border-collapse: collapse; }
  .caja { border: 1px solid #ccc; }
  .caja th { background: #1a3a5c; color: #fff; font-size: 8pt; font-weight: bold; text-align: left; padding: 9px 10px; text-transform: none; }
  .caja td { padding: 8px 10px; vertical-align: top; }
  .partes td { background: #f0f4f8; width: 50%; border-right: 1px solid #ccc; line-height: 1.75; }
  .partes td:last-child { border-right: 0; }
  h2 { color: #1a3a5c; font-size: 9.5pt; font-weight: bold; margin: 16px 0 6px; text-transform: uppercase; }
  .detalle td { border-top: 1px solid #ccc; background: #f0f4f8; }
  .detalle .c { text-align: center; white-space: nowrap; width: 150px; } .detalle .r { text-align: right; white-space: nowrap; }
  .detalle th.c { text-align: center; } .detalle th.r { text-align: right; }
  .detalle tr.resumen td { background: #fff; border-top: 1px solid #ccc; }
  .detalle tr.resumen td.etq { text-align: right; font-weight: bold; }
  .detalle tr.iva td { background: #fff; border-top: 0; color: #666; font-size: 8pt; }
  .detalle tr.total td { background: #e8f0f7; border-top: 1.5px solid #1a3a5c; color: #1a3a5c; font-weight: bold; font-size: 11pt; padding: 10px; }
  .letras { color: #666; font-size: 8pt; text-align: right; margin-top: 4px; }
  .pago td { background: #f0f4f8; border-top: 1px solid #ccc; padding: 9px 10px; }
  .pago tr:first-child td { border-top: 0; }
  .pago td.ent { color: #1a3a5c; font-weight: bold; width: 30%; }
  .pago small { color: #666; font-size: 7.5pt; font-weight: normal; }
  .limite { color: #1a3a5c; font-size: 8.5pt; margin-top: 8px; }
  .legal { border-top: 1px solid #ccc; margin-top: 12px; padding-top: 8px; color: #666; font-size: 7pt; text-align: center; line-height: 1.7; }
  .firma { margin-top: 34px; }
  .firma .linea { width: 210px; border-top: 1px solid #000; margin-bottom: 6px; }
  .firma b { font-size: 8.5pt; }
  .firma .g { color: #666; font-size: 8.5pt; }
  .firma .g2 { color: #666; font-size: 7pt; margin-top: 2px; }
  .sello { position: absolute; top: 150px; right: 40px; transform: rotate(-14deg); border: 4px solid; padding: 4px 16px; font: bold 22pt Helvetica, Arial, sans-serif; letter-spacing: .1em; opacity: .7; }
  .sello.pagada { color: #1f7a3a; } .sello.anulada { color: #a32020; }
  .acciones { text-align: right; margin-bottom: 14px; }
  .acciones button { font: inherit; padding: 7px 14px; border: 1px solid #1a3a5c; color: #1a3a5c; background: #fff; cursor: pointer; border-radius: 4px; }
  @media print { .acciones { display: none; } body { margin: 0; padding: 0; max-width: none; } }
</style></head><body>
${paraCorreo ? '' : '<div class="acciones"><button onclick="window.print()">Imprimir / Guardar PDF</button></div>'}
${sello}
<div class="titulo"><h1>CUENTA DE COBRO</h1>${cfg.subtitulo_cuenta ? `<div class="sub">${esc(cfg.subtitulo_cuenta)}</div>` : ''}</div>
<hr class="regla">
<div class="meta">
  <span>No. Cuenta de Cobro:&nbsp; ${esc(f.numero)}</span>
  <span>Fecha de Emisión:&nbsp; ${fechaLarga(f.fecha_emision)}</span>
</div>

<table class="caja partes">
  <tr><th>PRESTADOR DEL SERVICIO</th><th>CLIENTE</th></tr>
  <tr>
    <td>${esc(cfg.emisor_nombre)}${lineasEmisor.map((l) => `<br>${esc(l)}`).join('')}</td>
    <td>${esc(f.cliente_nombre)}${lineasCliente.map((l) => `<br>${esc(l)}`).join('')}</td>
  </tr>
</table>

<h2>Detalle del servicio</h2>
<table class="caja detalle">
  <tr><th>Descripción</th><th class="c">Período</th><th class="r">Valor</th></tr>
  <tr>
    <td>${esc(f.concepto)}${f.dominio ? `<br>${esc(f.dominio)}` : ''}</td>
    <td class="c">Mensual<br>${rangoPeriodo(f.periodo)}</td>
    <td class="r" style="vertical-align:middle">${total}</td>
  </tr>
  <tr class="resumen"><td></td><td class="etq">Subtotal</td><td class="r"><b>${total}</b></td></tr>
  <tr class="iva"><td></td><td style="text-align:right">IVA (No aplica — No<br>Responsable de IVA)</td><td class="r" style="vertical-align:middle">${moneda(0, cfg.moneda)}</td></tr>
  <tr class="total"><td></td><td style="text-align:right">TOTAL A PAGAR</td><td class="r">${total} ${esc(cfg.moneda)}</td></tr>
</table>
<div class="letras">Son: ${numeroALetras(f.valor)} ${cfg.moneda === 'COP' ? 'PESOS M/CTE' : esc(cfg.moneda)}</div>

<h2>Medio de pago</h2>
<table class="caja pago">
  ${medios.map((c) => `<tr><td class="ent">${esc(c.entidad)}${c.tipo ? `<br><small>${esc(c.tipo)}</small>` : ''}</td>
    <td>${c.numero ? `Número: ${esc(c.numero)}` : ''}${c.titular ? `<br>Titular: ${esc(c.titular)}` : ''}${c.nota ? `<br><small>${esc(c.nota)}</small>` : ''}</td></tr>`).join('')
    || '<tr><td>Consulta los medios de pago con tu proveedor.</td></tr>'}
</table>
<div class="limite"><b>Fecha límite de pago: ${fechaLarga(f.fecha_vencimiento)}.</b> Pasada esta fecha sin pago, los servicios (sitio web y correo corporativo) se suspenderán automáticamente hasta su normalización.</div>

${cfg.nota_legal ? `<div class="legal">Nota legal: ${esc(cfg.nota_legal)}</div>` : ''}

<div class="firma">
  <div class="linea"></div>
  <b>${esc(cfg.emisor_nombre)}</b>
  <div class="g">${esc(cfg.emisor_documento)} · Prestador del Servicio</div>
  <div class="g2">${esc(cfg.emisor_ciudad)} · ${fechaLarga(f.fecha_emision)}</div>
</div>
</body></html>`;
}

module.exports = { renderCuentaCobro, moneda, fechaLarga, esc };
