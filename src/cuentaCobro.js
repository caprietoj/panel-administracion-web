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
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: cur, maximumFractionDigits: cur === 'COP' ? 0 : 2 }).format(v);
}
function nombrePeriodo(p) {
  const [y, m] = p.split('-').map(Number);
  return `${MESES[m - 1]} de ${y}`;
}

function renderCuentaCobro(f, cfg, { paraCorreo = false } = {}) {
  const sello = f.estado === 'pagada' ? '<div class="sello pagada">PAGADA</div>'
    : f.estado === 'anulada' ? '<div class="sello anulada">ANULADA</div>' : '';
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Cuenta de cobro ${esc(f.numero)}</title>
<style>
  @page { size: letter; margin: 22mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color:#1b1b1b; max-width: 720px; margin: 32px auto; padding: 0 24px; line-height:1.55; font-size: 12pt; position:relative; }
  .top { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #1b1b1b; padding-bottom:14px; }
  .emisor b { font-size: 14pt; letter-spacing:.02em; }
  .emisor div, .num div { font-size: 10.5pt; color:#444; }
  .num { text-align:right; }
  .num h1 { font-size: 13pt; margin:0 0 4px; letter-spacing:.12em; }
  .num .n { font-size: 15pt; font-weight:bold; }
  .ciudad { margin: 26px 0 18px; }
  .centro { text-align:center; margin: 22px 0; }
  .centro .debe { letter-spacing:.2em; font-weight:bold; margin: 18px 0 6px; }
  .suma { border:1px solid #1b1b1b; padding:14px 18px; margin: 20px 0; }
  .suma .valor { font-size: 16pt; font-weight:bold; }
  table { width:100%; border-collapse:collapse; margin: 10px 0 20px; font-size: 11pt; }
  th, td { border-bottom:1px solid #bbb; padding:8px 6px; text-align:left; }
  th:last-child, td:last-child { text-align:right; }
  .pago { background:#f4f2ee; padding:12px 16px; font-size:11pt; }
  .pago table.medios { margin: 6px 0 10px; font-size: 10.5pt; }
  .pago table.medios td { border-bottom: 1px solid #ddd8cd; padding: 5px 6px; text-align:left; }
  .pago table.medios td:last-child { text-align:left; }
  .firma { margin-top: 64px; width: 280px; border-top:1px solid #1b1b1b; padding-top:6px; font-size:11pt; }
  .legal { margin-top: 28px; font-size: 9.5pt; color:#555; }
  .sello { position:absolute; top: 180px; right: 40px; transform: rotate(-14deg); border:4px solid; padding: 6px 18px; font: bold 26pt sans-serif; letter-spacing:.1em; opacity:.75; }
  .sello.pagada { color:#1f7a3a; } .sello.anulada { color:#a32020; }
  .acciones { text-align:right; margin-bottom: 16px; font-family: system-ui, sans-serif; }
  .acciones button { padding:8px 14px; border:1px solid #1b1b1b; background:#fff; cursor:pointer; border-radius:6px; }
  @media print { .acciones { display:none; } body { margin:0; } }
</style></head><body>
${paraCorreo ? '' : '<div class="acciones"><button onclick="window.print()">Imprimir / Guardar PDF</button></div>'}
${sello}
<div class="top">
  <div class="emisor">
    <b>${esc(cfg.emisor_nombre)}</b>
    <div>${esc(cfg.emisor_documento)}</div>
    ${cfg.emisor_direccion ? `<div>${esc(cfg.emisor_direccion)}</div>` : ''}
    ${cfg.emisor_telefono || cfg.emisor_email ? `<div>${esc([cfg.emisor_telefono, cfg.emisor_email].filter(Boolean).join(' · '))}</div>` : ''}
  </div>
  <div class="num"><h1>CUENTA DE COBRO</h1><div class="n">No. ${esc(f.numero)}</div><div>Vence: ${fechaLarga(f.fecha_vencimiento)}</div></div>
</div>

<div class="ciudad">${esc(cfg.emisor_ciudad)}, ${fechaLarga(f.fecha_emision)}</div>

<div class="centro">
  <div><b>${esc(f.cliente_nombre)}</b></div>
  ${f.cliente_documento ? `<div>${esc(f.cliente_documento)}</div>` : ''}
  <div class="debe">DEBE A:</div>
  <div><b>${esc(cfg.emisor_nombre)}</b></div>
  <div>${esc(cfg.emisor_documento)}</div>
</div>

<div class="suma">
  La suma de: <span class="valor">${moneda(f.valor, cfg.moneda)}</span><br>
  <span>(${numeroALetras(f.valor)} ${cfg.moneda === 'COP' ? 'PESOS M/CTE' : cfg.moneda})</span>
</div>

<table>
  <thead><tr><th>Concepto</th><th>Periodo</th><th>Valor</th></tr></thead>
  <tbody><tr><td>${esc(f.concepto)}${f.dominio ? `<br><small>${esc(f.dominio)}</small>` : ''}</td><td>${nombrePeriodo(f.periodo)}</td><td>${moneda(f.valor, cfg.moneda)}</td></tr></tbody>
  <tfoot><tr><th colspan="2">Total a pagar</th><th>${moneda(f.valor, cfg.moneda)}</th></tr></tfoot>
</table>

<div class="pago">
  <b>Medios de pago:</b>
  <table class="medios">${cuentasPago(cfg).map((c) => `<tr><td><b>${esc(c.entidad)}</b>${c.principal ? ' <small>(preferido)</small>' : ''}</td><td>${esc(c.tipo || '')}</td><td><b>${esc(c.numero || '')}</b></td><td>${esc(c.titular || '')}${c.nota ? `<br><small>${esc(c.nota)}</small>` : ''}</td></tr>`).join('') || '<tr><td>Consulta los medios de pago con tu proveedor.</td></tr>'}</table>
  Fecha límite de pago: <b>${fechaLarga(f.fecha_vencimiento)}</b>. Pasada esta fecha sin pago, los servicios (sitio web y correo corporativo) se suspenderán automáticamente hasta su normalización.
</div>

<div class="firma"><b>${esc(cfg.emisor_nombre)}</b><br>${esc(cfg.emisor_documento)}</div>
${cfg.nota_legal ? `<div class="legal">${esc(cfg.nota_legal)}</div>` : ''}
</body></html>`;
}

module.exports = { renderCuentaCobro, moneda, fechaLarga, esc };
