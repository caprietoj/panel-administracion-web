// Panel de administración — JavaScript sin dependencias.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let SIS = {};
let CFG = { moneda: 'COP' };

async function api(metodo, url, cuerpo) {
  const r = await fetch('/api' + url, {
    method: metodo,
    headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (r.status === 401 && url !== '/login') { mostrarLogin(); throw new Error('Sesión expirada'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

const dinero = (v) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: CFG.moneda || 'COP', maximumFractionDigits: (CFG.moneda || 'COP') === 'COP' ? 0 : 2 }).format(v || 0);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fecha = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.slice(0, 10).split('-'); return `${Number(d)} ${MESES[m - 1]} ${y}`; };
const periodo = (p) => { const [y, m] = p.split('-'); return `${MESES[m - 1]} ${y}`; };
const pill = (e) => `<span class="pill ${e}">${esc({ activo: 'Activo', suspendido: 'Suspendido', cancelado: 'Cancelado', pendiente: 'Pendiente', vencida: 'Vencida', pagada: 'Pagada', anulada: 'Anulada' }[e] || e)}</span>`;
const diasHasta = (iso) => { const a = new Date(SIS.hoy + 'T00:00'); const b = new Date(iso + 'T00:00'); return Math.round((b - a) / 864e5); };

function toast(msg, error = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (error ? ' error' : ''); t.hidden = false;
  clearTimeout(t._t); t._t = setTimeout(() => (t.hidden = true), 3800);
}
async function accion(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); throw e; }
}

// ---------- Modal ----------
$('#modalForm').addEventListener('submit', (e) => e.preventDefault());
function modal({ titulo, cuerpo, botones = [] }) {
  const d = $('#modal');
  $('#modalTitulo').textContent = titulo;
  $('#modalCuerpo').innerHTML = cuerpo;
  const pie = $('#modalPie'); pie.innerHTML = '';
  botones.forEach((b) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'btn ' + (b.clase || ''); el.textContent = b.texto;
    el.onclick = async () => {
      if (!b.accion) return d.close();
      el.disabled = true;
      try { const r = await b.accion(datosForm($('#modalCuerpo'))); if (r !== false) d.close(); }
      catch (e) { toast(e.message, true); } finally { el.disabled = false; }
    };
    pie.appendChild(el);
  });
  $('[data-cerrar]', d).onclick = () => d.close();
  d.showModal();
  return d;
}
function datosForm(raiz) {
  const o = {};
  $$('[name]', raiz).forEach((el) => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
  return o;
}
function confirmar(titulo, texto, textoBtn = 'Confirmar', clase = 'primario') {
  return new Promise((res) => {
    modal({ titulo, cuerpo: `<p style="margin:0;line-height:1.6">${texto}</p>`, botones: [
      { texto: 'Cancelar', accion: () => res(false) },
      { texto: textoBtn, clase, accion: () => res(true) },
    ] });
    $('#modal').addEventListener('close', () => res(false), { once: true });
  });
}

// ---------- Sesión ----------
function mostrarLogin() { $('#app').hidden = true; $('#login').hidden = false; }
$('#formLogin').onsubmit = async (e) => {
  e.preventDefault();
  $('#loginError').textContent = '';
  try { await api('POST', '/login', datosForm(e.target)); iniciar(); }
  catch (err) { $('#loginError').textContent = err.message; }
};
function formClave() {
  modal({
    titulo: 'Cambiar contraseña',
    cuerpo: `<div class="campos">
      <label class="ancho">Contraseña actual<input type="password" name="actual" autocomplete="current-password"></label>
      <label>Nueva contraseña<input type="password" name="nueva" autocomplete="new-password" minlength="8">
        <span class="ayuda">Mínimo 8 caracteres.</span></label>
      <label>Confirmar nueva contraseña<input type="password" name="confirmar" autocomplete="new-password"></label>
      <label class="check ancho"><input type="checkbox" id="verClaves"> Mostrar contraseñas</label>
    </div>`,
    botones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar contraseña', clase: 'primario', accion: async (d) => {
        if ((d.nueva || '').length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres');
        if (d.nueva !== d.confirmar) throw new Error('La confirmación no coincide');
        await api('POST', '/password', { actual: d.actual, nueva: d.nueva, confirmar: d.confirmar });
        toast('Contraseña actualizada');
      } },
    ],
  });
  $('#verClaves').onchange = (e) => $$('#modalCuerpo input[type=password], #modalCuerpo input[data-clave]').forEach((i) => { i.dataset.clave = 1; i.type = e.target.checked ? 'text' : 'password'; });
}
$('#btnClave').onclick = formClave;
$('#btnSalir').onclick = async () => { await api('POST', '/logout'); mostrarLogin(); };

async function iniciar() {
  try { await api('GET', '/sesion'); } catch { return mostrarLogin(); }
  $('#login').hidden = true; $('#app').hidden = false;
  [SIS, CFG] = await Promise.all([api('GET', '/sistema'), api('GET', '/config')]);
  $('#bannerSim').hidden = !SIS.simulacion;
  const est = (on, t) => `<span class="${on ? 'on' : 'off'}">${t}</span>`;
  $('#estadoSistema').innerHTML = est(SIS.smtp, 'Correo SMTP') + est(SIS.google, 'Google Workspace') + est(SIS.cloudflare, 'Cloudflare') + est(SIS.whm, 'WHM / cPanel') + `<span class="hoy">Hoy: ${fecha(SIS.hoy)}</span>`;
  router();
}
window.addEventListener('hashchange', router);

// ---------- Router ----------
const VISTAS = { resumen: vResumen, contratos: vContratos, contrato: vContrato, facturas: vFacturas, clientes: vClientes, registro: vRegistro, config: vConfig };
async function router() {
  if ($('#app').hidden) return;
  const [nombre, arg] = (location.hash.slice(1) || 'resumen').split('/');
  $$('.lateral nav a').forEach((a) => a.classList.toggle('activo', a.dataset.vista === (nombre === 'contrato' ? 'contratos' : nombre)));
  const v = $('#vista');
  try { await (VISTAS[nombre] || vResumen)(v, arg); }
  catch (e) { v.innerHTML = `<div class="panel">${esc(e.message)}</div>`; }
}
const recargar = () => router();

// ---------- Resumen ----------
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function fechaHoyLarga() {
  const [y, m, d] = SIS.hoy.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function encabezado(titulo, subtitulo, acciones = '', eyebrow = '') {
  return `<div class="encabezado"><div>
      ${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}
      <h1>${esc(titulo)}</h1>${subtitulo ? `<p class="subt">${esc(subtitulo)}</p>` : ''}
    </div>${acciones ? `<div class="acciones">${acciones}</div>` : ''}</div>`;
}
function relativo(d) {
  if (d === 0) return 'Vence hoy';
  if (d === 1) return 'Vence mañana';
  if (d > 1) return `En ${d} días`;
  return d === -1 ? 'Venció ayer' : `Venció hace ${-d} días`;
}
const ICONO_EVENTO = { factura: 'doc', pago: 'ok', pagada: 'ok', reactivado: 'ok', desbloqueo_web: 'ok', desbloqueo_workspace: 'ok',
  vencida: 'alerta', suspendido: 'alerta', bloqueo_web: 'alerta', bloqueo_workspace: 'alerta', error: 'alerta' };

async function vResumen(v) {
  const r = await api('GET', '/resumen');
  const mes = MESES_LARGOS[Number(SIS.hoy.slice(5, 7)) - 1];
  const pct = r.facturado_mes ? Math.min(100, Math.round((r.recaudado_mes / r.facturado_mes) * 100)) : 0;
  v.innerHTML = `
  ${encabezado('Resumen', 'Estado de tus contratos, cobros y servicios.',
    '<button class="btn" id="btnCiclo">Ejecutar revisión</button><button class="btn primario" id="btnNuevoContrato">+ Nuevo contrato</button>',
    fechaHoyLarga())}
  <div class="tarjetas">
    <div class="tarjeta">
      <div class="etq">Ingreso mensual</div><div class="num">${dinero(r.ingreso_mensual)}</div>
      <div class="pie">${r.contratos_vigentes} contrato${r.contratos_vigentes === 1 ? '' : 's'} vigente${r.contratos_vigentes === 1 ? '' : 's'}</div>
    </div>
    <div class="tarjeta">
      <div class="etq">Recaudado en ${mes}</div><div class="num">${dinero(r.recaudado_mes)}</div>
      <div class="barra" title="${pct}% de lo facturado"><span style="width:${pct}%"></span></div>
      <div class="pie">${pct}% de ${dinero(r.facturado_mes)} facturado</div>
    </div>
    <div class="tarjeta">
      <div class="etq">Por cobrar</div><div class="num">${dinero(r.por_cobrar)}</div>
      <div class="pie">${r.cuentas_por_cobrar} cuenta${r.cuentas_por_cobrar === 1 ? '' : 's'} de cobro abierta${r.cuentas_por_cobrar === 1 ? '' : 's'}</div>
    </div>
    <div class="tarjeta ${r.vencido ? 'alerta' : ''}">
      <div class="etq">En mora</div><div class="num">${dinero(r.vencido)}</div>
      <div class="pie">${r.cuentas_vencidas} vencida${r.cuentas_vencidas === 1 ? '' : 's'} · ${r.contratos_suspendidos} servicio${r.contratos_suspendidos === 1 ? '' : 's'} suspendido${r.contratos_suspendidos === 1 ? '' : 's'}</div>
    </div>
  </div>

  <div class="rejilla-2">
    <section class="panel sin-pad">
      <div class="panel-cab"><div><h2>Próximos vencimientos</h2><p class="subt">Cuentas de cobro pendientes y vencidas</p></div>
        <a href="#facturas" class="enlace">Ver todas →</a></div>
      ${r.proximos_vencimientos.length ? `<table class="tabla-lite">
        <thead><tr><th>Cliente</th><th>Vencimiento</th><th>Estado</th><th class="num">Saldo</th><th></th></tr></thead>
        <tbody>${r.proximos_vencimientos.map((f) => {
          const d = diasHasta(f.fecha_vencimiento);
          return `<tr>
            <td><a class="fuerte" href="#contrato/${f.contrato_id}">${esc(f.cliente)}</a><div class="sec">${esc(f.numero)}${f.dominio ? ` · ${esc(f.dominio)}` : ''}</div></td>
            <td>${fecha(f.fecha_vencimiento)}<div class="sec ${d < 0 ? 'rojo' : d <= 3 ? 'ambar' : ''}">${relativo(d)}</div></td>
            <td>${pill(f.estado)}</td>
            <td class="num fuerte">${dinero(f.saldo)}</td>
            <td class="num"><button class="btn chico" data-pago="${f.id}">Registrar pago</button></td></tr>`;
        }).join('')}</tbody></table>` : '<div class="vacio">Estás al día: no hay cuentas pendientes.</div>'}
    </section>
    <section class="panel">
      <div class="panel-cab plano"><div><h2>Facturado vs. recaudado</h2><p class="subt">Últimos 6 meses</p></div></div>
      ${grafico(r.historico)}
    </section>
  </div>

  <section class="panel sin-pad">
    <div class="panel-cab"><div><h2>Actividad reciente</h2><p class="subt">Facturación, pagos, bloqueos y reactivaciones</p></div>
      <a href="#registro" class="enlace">Ver registro →</a></div>
    ${r.actividad.length ? `<ul class="actividad">${r.actividad.map((e) => `<li>
      <span class="punto ${ICONO_EVENTO[e.tipo] || ''}"></span>
      <div><div>${e.cliente ? `<a class="fuerte" href="#contrato/${e.contrato_id}">${esc(e.cliente)}</a> · ` : ''}${esc(e.detalle)}</div>
      <div class="sec">${esc(e.tipo.replace(/_/g, ' '))} · ${fecha(e.fecha)} ${esc(e.fecha.slice(11, 16))}</div></div></li>`).join('')}</ul>`
      : '<div class="vacio">Sin actividad todavía.</div>'}
  </section>`;
  $('#btnCiclo').onclick = async () => {
    const res = await accion(() => api('POST', '/ciclo'));
    if (res) toast(`Revisión: ${res.generadas} cuentas nuevas, ${res.suspendidos} suspendidos, ${res.reactivados} reactivados`);
    recargar();
  };
  $('#btnNuevoContrato').onclick = () => formContrato();
  $$('[data-pago]', v).forEach((b) => (b.onclick = () => formPago(b.dataset.pago)));
}

function compacto(v) {
  if (v >= 1e6) return `$${(v / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)} mil`;
  return `$${v}`;
}
function grafico(datos) {
  if (!datos.length) return '<div class="vacio">Aún no hay facturación</div>';
  const W = 460, H = 260, izq = 62, abajo = 28, arriba = 10;
  const bruto = Math.max(...datos.flatMap((d) => [d.facturado, d.recaudado]), 1);
  const paso = Math.pow(10, Math.floor(Math.log10(bruto))) / 2;
  const max = Math.ceil(bruto / paso) * paso;
  const alto = H - abajo - arriba;
  const y = (v) => arriba + alto - (v / max) * alto;
  const lineas = [0, .25, .5, .75, 1].map((t) => `<line x1="${izq}" x2="${W}" y1="${y(max * t)}" y2="${y(max * t)}" stroke="#e4e9ef"/>
    <text x="${izq - 8}" y="${y(max * t) + 3.5}" text-anchor="end" font-size="11.5" fill="#8a94a0">${compacto(max * t)}</text>`).join('');
  const ancho = (W - izq) / datos.length, b = Math.min(22, ancho / 3.2);
  const barras = datos.map((d, i) => {
    const x = izq + i * ancho + ancho / 2;
    return `<rect x="${x - b - 2}" y="${y(d.facturado)}" width="${b}" height="${alto + arriba - y(d.facturado)}" rx="2" fill="#c5d3e2"><title>Facturado ${dinero(d.facturado)}</title></rect>
      <rect x="${x + 2}" y="${y(d.recaudado)}" width="${b}" height="${alto + arriba - y(d.recaudado)}" rx="2" fill="#1a3a5c"><title>Recaudado ${dinero(d.recaudado)}</title></rect>
      <text x="${x}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#555f6b">${periodo(d.periodo)}</text>`;
  }).join('');
  return `<div class="grafico"><svg viewBox="0 0 ${W} ${H}">${lineas}${barras}</svg>
    <div class="leyenda"><span><i style="background:#c5d3e2"></i>Facturado</span><span><i style="background:#1a3a5c"></i>Recaudado</span></div></div>`;
}

// ---------- Contratos ----------
async function vContratos(v) {
  const lista = await api('GET', '/contratos');
  v.innerHTML = `
  ${encabezado('Contratos', 'Servicios que facturas cada mes y cómo se bloquean si no hay pago.', '<button class="btn primario" id="btnNuevo">+ Nuevo contrato</button>')}
  <div class="tabla-wrap">${lista.length ? `<table>
    <thead><tr><th>Cliente / servicio</th><th>Dominio</th><th class="num">Mensualidad</th><th>Facturación</th><th>Bloqueo</th><th>Estado</th></tr></thead>
    <tbody>${lista.map((c) => `<tr class="clic" data-id="${c.id}">
      <td><b>${esc(c.cliente_nombre)}</b><div class="sec">${esc(c.servicio)}</div></td>
      <td>${esc(c.dominio || '—')}</td>
      <td class="num">${dinero(c.valor_mensual)}</td>
      <td>Día ${c.dia_facturacion}<div class="sec">${c.dias_plazo} días de plazo</div></td>
      <td>${c.auto_bloqueo ? 'Automático' : '<span class="sec">Manual</span>'}<div class="sec">${metodoTxt(c)}</div></td>
      <td>${pill(c.estado)}${c.vencidas ? `<div class="sec" style="color:var(--peligro)">${c.vencidas} vencida(s)</div>` : ''}</td>
    </tr>`).join('')}</tbody></table>` : '<div class="vacio">Aún no tienes contratos. Crea primero un cliente y luego su contrato.</div>'}</div>`;
  $('#btnNuevo').onclick = () => formContrato();
  $$('tr[data-id]', v).forEach((tr) => (tr.onclick = () => (location.hash = `contrato/${tr.dataset.id}`)));
}
function metodoTxt(c) {
  const w = { ninguno: '', killswitch: 'Web: kill-switch', cloudflare: 'Web: Cloudflare DNS', whm: 'Web: cPanel' }[c.web_metodo];
  const g = { ninguno: '', directory: 'Workspace: usuarios', reseller: 'Workspace: suscripción' }[c.gw_metodo];
  return [w, g].filter(Boolean).join(' · ') || 'Sin integraciones';
}

async function formContrato(c = null) {
  const clientes = await api('GET', '/clientes');
  if (!clientes.length) {
    toast('Primero crea un cliente');
    return formCliente(null, () => formContrato());
  }
  c = c || { dia_facturacion: 1, dias_plazo: 5, fecha_inicio: SIS.hoy, auto_bloqueo: 1, web_metodo: 'killswitch', gw_metodo: 'ninguno', gw_excluir_admin: 1 };
  const opt = (val, txt, sel) => `<option value="${val}" ${String(sel) === String(val) ? 'selected' : ''}>${txt}</option>`;
  modal({
    titulo: c.id ? 'Editar contrato' : 'Nuevo contrato',
    cuerpo: `<div class="campos">
      <label class="ancho">Cliente<select name="cliente_id">${clientes.map((cl) => opt(cl.id, esc(cl.nombre), c.cliente_id)).join('')}</select></label>
      <label class="ancho">Servicio / concepto<input name="servicio" value="${esc(c.servicio || '')}" placeholder="Hosting, mantenimiento y soporte del sitio web"></label>
      <label>Dominio del sitio<input name="dominio" value="${esc(c.dominio || '')}" placeholder="cliente.com"></label>
      <label>Valor mensual (${esc(CFG.moneda)})<input name="valor_mensual" type="number" min="0" step="1000" value="${c.valor_mensual ?? ''}"></label>
      <label>Día de facturación (1–28)<input name="dia_facturacion" type="number" min="1" max="28" value="${c.dia_facturacion}"></label>
      <label>Días de plazo para pagar<input name="dias_plazo" type="number" min="0" max="90" value="${c.dias_plazo}">
        <span class="ayuda">Pasados estos días sin pago, se bloquea.</span></label>
      <label>Fecha de inicio<input name="fecha_inicio" type="date" value="${esc(c.fecha_inicio || '')}"></label>
      <label>Fecha de fin (opcional)<input name="fecha_fin" type="date" value="${esc(c.fecha_fin || '')}"></label>
      <label class="check ancho"><input type="checkbox" name="auto_bloqueo" ${c.auto_bloqueo ? 'checked' : ''}> Bloquear automáticamente si no paga dentro del plazo</label>
    </div>
    <fieldset><legend>Bloqueo del sitio web</legend>
      <div class="campos">
        <label class="ancho">Método<select name="web_metodo" id="webMetodo">
          ${opt('killswitch', 'Kill-switch (plugin/código en el sitio) — recomendado', c.web_metodo)}
          ${opt('cloudflare', 'Cloudflare: redirigir DNS a página de suspensión', c.web_metodo)}
          ${opt('whm', 'cPanel/WHM: suspender cuenta de hosting', c.web_metodo)}
          ${opt('ninguno', 'No bloquear el sitio', c.web_metodo)}</select></label>
        <label class="ancho" data-web="cloudflare">Zone ID de Cloudflare<input name="cf_zone_id" value="${esc(c.cf_zone_id || '')}"></label>
        <label class="ancho" data-web="whm">Usuario cPanel de la cuenta<input name="whm_usuario" value="${esc(c.whm_usuario || '')}"></label>
        <p class="ayuda ancho" data-web="killswitch">Al guardar, en el detalle del contrato verás el código para instalar en el sitio (WordPress, PHP o HTML).</p>
      </div>
    </fieldset>
    <fieldset><legend>Bloqueo de correos Google Workspace</legend>
      <div class="campos">
        <label class="ancho">Método<select name="gw_metodo" id="gwMetodo">
          ${opt('ninguno', 'No bloquear correos', c.gw_metodo)}
          ${opt('directory', 'Suspender usuarios del dominio (Admin SDK)', c.gw_metodo)}
          ${opt('reseller', 'Suspender suscripción (soy revendedor de Google)', c.gw_metodo)}</select></label>
        <label data-gw="directory">Dominio de Workspace<input name="gw_dominio" value="${esc(c.gw_dominio || '')}" placeholder="cliente.com"></label>
        <label data-gw="directory">Email del superadministrador<input name="gw_admin_email" value="${esc(c.gw_admin_email || '')}" placeholder="admin@cliente.com">
          <span class="ayuda">Esta cuenta nunca se suspende (se usa para reactivar).</span></label>
        <label class="check ancho" data-gw="directory"><input type="checkbox" name="gw_excluir_admin" ${c.gw_excluir_admin ? 'checked' : ''}> No suspender a otros administradores</label>
        <label data-gw="reseller">Customer ID<input name="gw_customer_id" value="${esc(c.gw_customer_id || '')}"></label>
        <label data-gw="reseller">Subscription ID<input name="gw_subscription_id" value="${esc(c.gw_subscription_id || '')}"></label>
      </div>
    </fieldset>
    <label style="margin-top:14px">Notas<textarea name="notas">${esc(c.notas || '')}</textarea></label>`,
    botones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar contrato', clase: 'primario', accion: async (d) => {
        if (c.id) { await api('PUT', `/contratos/${c.id}`, d); toast('Contrato actualizado'); }
        else { const r = await api('POST', '/contratos', d); toast('Contrato creado'); location.hash = `contrato/${r.id}`; }
        recargar();
      } },
    ],
  });
  const sync = () => {
    $$('[data-web]').forEach((el) => (el.hidden = el.dataset.web !== $('#webMetodo').value));
    $$('[data-gw]').forEach((el) => (el.hidden = el.dataset.gw !== $('#gwMetodo').value));
  };
  $('#webMetodo').onchange = $('#gwMetodo').onchange = sync; sync();
}

async function vContrato(v, id) {
  const [c, facturas, eventos] = await Promise.all([api('GET', `/contratos/${id}`), api('GET', `/facturas?contrato_id=${id}`), api('GET', `/eventos?contrato_id=${id}`)]);
  if (!c) throw new Error('Contrato no encontrado');
  const saldo = facturas.filter((f) => ['pendiente', 'vencida'].includes(f.estado)).reduce((s, f) => s + f.valor - f.pagado, 0);
  v.innerHTML = `
  <p style="margin:0 0 12px"><a href="#contratos">← Contratos</a></p>
  <div class="panel">
    <div class="detalle-cab">
      <div><h1>${esc(c.cliente_nombre)}</h1><div style="color:var(--tinta-2);margin-top:4px">${esc(c.servicio)}${c.dominio ? ` · <a href="https://${esc(c.dominio)}" target="_blank" rel="noopener">${esc(c.dominio)}</a>` : ''}</div></div>
      <div class="acciones" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${pill(c.estado)}
        ${c.estado !== 'cancelado' ? `<button class="btn" id="bFacturar">Generar cuenta de cobro</button>
        <button class="btn" id="bEditar">Editar</button>
        ${c.estado === 'suspendido' ? '<button class="btn primario" id="bReactivar">Reactivar servicios</button>' : '<button class="btn peligro" id="bSuspender">Suspender ahora</button>'}
        <button class="btn fantasma" id="bCancelar">Cancelar contrato</button>` : ''}
      </div>
    </div>
    <div class="datos">
      <div>Mensualidad<b>${dinero(c.valor_mensual)}</b></div>
      <div>Saldo pendiente<b style="${saldo ? 'color:var(--peligro)' : ''}">${dinero(saldo)}</b></div>
      <div>Se factura<b>Día ${c.dia_facturacion} de cada mes</b></div>
      <div>Plazo de pago<b>${c.dias_plazo} días</b></div>
      <div>Bloqueo<b>${c.auto_bloqueo ? 'Automático' : 'Manual'}</b></div>
      <div>Integraciones<b style="font-weight:500;font-size:13px">${metodoTxt(c)}</b></div>
      <div>Vigencia<b>${fecha(c.fecha_inicio)} → ${c.fecha_fin ? fecha(c.fecha_fin) : 'indefinida'}</b></div>
      <div>Email del cliente<b style="font-weight:500">${esc(c.cliente_email || '—')}</b></div>
    </div>
    ${c.notas ? `<p class="ayuda">${esc(c.notas)}</p>` : ''}
  </div>
  <div class="tabs"><button class="activo" data-tab="f">Cuentas de cobro (${facturas.length})</button><button data-tab="i">Instalar bloqueo en el sitio</button><button data-tab="r">Registro</button></div>
  <div id="tab-f">${tablaFacturas(facturas, false)}</div>
  <div id="tab-i" hidden>${integracion(c)}</div>
  <div id="tab-r" hidden><div class="panel">${listaEventos(eventos, false)}</div></div>`;

  $$('.tabs button', v).forEach((b) => (b.onclick = () => {
    $$('.tabs button', v).forEach((x) => x.classList.toggle('activo', x === b));
    ['f', 'i', 'r'].forEach((t) => ($(`#tab-${t}`).hidden = t !== b.dataset.tab));
  }));
  enlazarFacturas(v);
  $$('.copiar', v).forEach((b) => (b.onclick = () => { navigator.clipboard.writeText(b.nextElementSibling.textContent); toast('Copiado'); }));
  const on = (sel, fn) => { const el = $(sel, v); if (el) el.onclick = fn; };
  on('#bEditar', () => formContrato(c));
  on('#bFacturar', async () => {
    const p = SIS.hoy.slice(0, 7);
    if (await confirmar('Generar cuenta de cobro', `Se generará la cuenta de cobro de <b>${periodo(p)}</b> con fecha de hoy y vencimiento en ${c.dias_plazo} días.`, 'Generar')) {
      await accion(() => api('POST', `/contratos/${id}/facturar`, { periodo: p }), 'Cuenta de cobro generada'); recargar();
    }
  });
  on('#bSuspender', async () => {
    if (await confirmar('Suspender servicios', `Se bloqueará <b>${esc(c.dominio || 'el sitio')}</b>${c.gw_metodo !== 'ninguno' ? ' y los correos de Google Workspace' : ''}. Una suspensión manual <b>no</b> se revierte sola al pagar; tendrás que reactivarla tú.`, 'Suspender', 'peligro')) {
      const r = await accion(() => api('POST', `/contratos/${id}/suspender`, {}));
      toast(r.ok ? 'Servicios suspendidos' : 'Suspendido con errores: ' + r.errores.join('; '), !r.ok); recargar();
    }
  });
  on('#bReactivar', async () => {
    const r = await accion(() => api('POST', `/contratos/${id}/reactivar`, {}));
    toast(r.ok ? 'Servicios reactivados' : 'No se pudo reactivar: ' + r.errores.join('; '), !r.ok); recargar();
  });
  on('#bCancelar', async () => {
    if (await confirmar('Cancelar contrato', 'No se generarán más cuentas de cobro. El kill-switch mostrará el sitio como suspendido.', 'Cancelar contrato', 'peligro')) {
      await accion(() => api('POST', `/contratos/${id}/cancelar`), 'Contrato cancelado'); recargar();
    }
  });
}

function integracion(c) {
  const url = SIS.url_publica.replace(/\/$/, '');
  const wp = `<?php
/**
 * Plugin Name: Estado del servicio
 * Guardar como: wp-content/mu-plugins/estado-servicio.php
 */
if (!defined('ABSPATH')) exit;
add_action('plugins_loaded', function () {
    if (defined('WP_CLI') && WP_CLI) return;
    $e = get_transient('gc_estado_servicio');
    if ($e === false) {
        $r = wp_remote_get('${url}/api/estado/${c.token}', ['timeout' => 4]);
        $e = (!is_wp_error($r) && wp_remote_retrieve_response_code($r) === 200)
            ? json_decode(wp_remote_retrieve_body($r), true) : ['activo' => true];
        set_transient('gc_estado_servicio', $e, 5 * MINUTE_IN_SECONDS);
    }
    if (empty($e['activo'])) {
        status_header(503);
        echo '<!DOCTYPE html><meta charset="utf-8"><title>Sitio suspendido</title><div style="font-family:system-ui;max-width:520px;margin:15vh auto;text-align:center"><h1>Sitio temporalmente suspendido</h1><p>' . esc_html($e['mensaje'] ?? '') . '</p></div>';
        exit;
    }
}, 0);`;
  const php = `<?php // Al inicio de index.php:  require __DIR__ . '/estado-servicio.php';
$c = sys_get_temp_dir() . '/estado_servicio.json';
if (is_file($c) && time() - filemtime($c) < 300) { $e = json_decode(file_get_contents($c), true); }
else {
    $b = @file_get_contents('${url}/api/estado/${c.token}', false, stream_context_create(['http' => ['timeout' => 4]]));
    $e = $b ? json_decode($b, true) : ['activo' => true];
    @file_put_contents($c, json_encode($e));
}
if (empty($e['activo'])) {
    http_response_code(503);
    echo '<!DOCTYPE html><meta charset="utf-8"><title>Sitio suspendido</title><div style="font-family:system-ui;max-width:520px;margin:15vh auto;text-align:center"><h1>Sitio temporalmente suspendido</h1><p>' . htmlspecialchars($e['mensaje'] ?? '') . '</p></div>';
    exit;
}`;
  const js = `<script src="${url}/ks/${c.token}.js"></script>`;
  const bloque = (t, codigo, ayuda) => `<h3 style="margin-top:22px">${t}</h3><p class="ayuda">${ayuda}</p><div class="codigo"><button class="btn chico copiar">Copiar</button><pre>${esc(codigo)}</pre></div>`;
  return `<div class="panel">
    <p class="ayuda" style="margin-top:0">El sitio del cliente consulta <code>${esc(url)}/api/estado/${esc(c.token.slice(0, 6))}…</code> cada 5 minutos. Si el contrato está suspendido o cancelado, muestra la página de suspensión. Si este panel no responde, el sitio sigue funcionando normal.
    ${/localhost|127\.0\.0\.1/.test(url) ? '<br><b style="color:var(--aviso)">Ojo: la URL es localhost. Define URL_PUBLICA en .env con el dominio real del panel antes de instalar.</b>' : ''}</p>
    ${bloque('WordPress (recomendado)', wp, 'Súbelo como archivo a <code>wp-content/mu-plugins/</code>. Los must-use plugins no aparecen para desactivar en el panel de WordPress.')}
    ${bloque('Sitio PHP', php, 'Guárdalo como <code>estado-servicio.php</code> e inclúyelo al inicio de <code>index.php</code>.')}
    ${bloque('Sitio HTML estático (menos robusto)', js, 'Pega esta línea justo después de <code>&lt;head&gt;</code> en todas las páginas. Se puede saltar desactivando JavaScript; úsalo solo si no hay PHP.')}
    <button class="btn chico" id="bToken">Regenerar token</button>
  </div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.id !== 'bToken') return;
  const id = location.hash.split('/')[1];
  if (await confirmar('Regenerar token', 'El código instalado en el sitio dejará de funcionar hasta que lo reemplaces con el nuevo.', 'Regenerar', 'peligro')) {
    await accion(() => api('POST', `/contratos/${id}/regenerar-token`), 'Token regenerado'); recargar();
  }
});

// ---------- Facturas ----------
let filtroFacturas = '';
async function vFacturas(v) {
  const lista = await api('GET', `/facturas${filtroFacturas ? `?estado=${filtroFacturas}` : ''}`);
  const f = (val, t) => `<button data-f="${val}" class="${filtroFacturas === val ? 'activo' : ''}">${t}</button>`;
  v.innerHTML = `${encabezado('Cuentas de cobro', 'Generadas automáticamente el día de facturación de cada contrato.')}
    <div class="filtros">${f('', 'Todas')}${f('pendiente', 'Pendientes')}${f('vencida', 'Vencidas')}${f('pagada', 'Pagadas')}${f('anulada', 'Anuladas')}</div>
    ${tablaFacturas(lista, true)}`;
  $$('[data-f]', v).forEach((b) => (b.onclick = () => { filtroFacturas = b.dataset.f; recargar(); }));
  enlazarFacturas(v);
}
function tablaFacturas(lista, conCliente) {
  if (!lista.length) return '<div class="tabla-wrap"><div class="vacio">No hay cuentas de cobro todavía. Se generan solas el día de facturación de cada contrato.</div></div>';
  return `<div class="tabla-wrap"><table><thead><tr><th>Número</th>${conCliente ? '<th>Cliente</th>' : ''}<th>Periodo</th><th>Emisión</th><th>Vence</th><th class="num">Valor</th><th class="num">Pagado</th><th>Estado</th><th></th></tr></thead>
  <tbody>${lista.map((f) => `<tr>
    <td><b>${esc(f.numero)}</b>${f.enviada_en ? '<div class="sec">✉ enviada</div>' : ''}</td>
    ${conCliente ? `<td><a href="#contrato/${f.contrato_id}">${esc(f.cliente_nombre)}</a><div class="sec">${esc(f.dominio || f.servicio)}</div></td>` : ''}
    <td>${periodo(f.periodo)}</td><td>${fecha(f.fecha_emision)}</td><td>${fecha(f.fecha_vencimiento)}</td>
    <td class="num">${dinero(f.valor)}</td><td class="num">${f.pagado ? dinero(f.pagado) : '—'}</td><td>${pill(f.estado)}</td>
    <td class="num" style="white-space:nowrap">
      <a class="btn chico" href="/facturas/${f.id}" target="_blank">Ver</a>
      ${['pendiente', 'vencida'].includes(f.estado) ? `<button class="btn chico primario" data-pago="${f.id}">Pago</button>` : ''}
      <button class="btn chico fantasma" data-mas="${f.id}" data-estado="${f.estado}" title="Más">⋯</button>
    </td></tr>`).join('')}</tbody></table></div>`;
}
function enlazarFacturas(raiz) {
  $$('[data-pago]', raiz).forEach((b) => (b.onclick = () => formPago(b.dataset.pago)));
  $$('[data-mas]', raiz).forEach((b) => (b.onclick = () => masFactura(b.dataset.mas, b.dataset.estado)));
}
async function masFactura(id, estado) {
  const pagos = await api('GET', `/facturas/${id}/pagos`);
  modal({
    titulo: 'Cuenta de cobro',
    cuerpo: `<h3>Pagos registrados</h3>${pagos.length ? `<table><tbody>${pagos.map((p) => `<tr><td>${fecha(p.fecha)}</td><td>${esc(p.metodo)}<div class="sec">${esc(p.referencia)}</div></td><td class="num">${dinero(p.valor)}</td><td class="num"><button type="button" class="btn chico peligro" data-borrar="${p.id}">Eliminar</button></td></tr>`).join('')}</tbody></table>` : '<p class="ayuda">Sin pagos.</p>'}`,
    botones: [
      { texto: 'Enviar por correo', accion: async () => { await api('POST', `/facturas/${id}/enviar`); toast('Enviada'); recargar(); } },
      ...(estado !== 'anulada' && estado !== 'pagada' ? [{ texto: 'Anular', clase: 'peligro', accion: async () => { await api('POST', `/facturas/${id}/anular`); toast('Anulada'); recargar(); } }] : []),
      { texto: 'Cerrar' },
    ],
  });
  $$('[data-borrar]').forEach((b) => (b.onclick = async () => {
    await accion(() => api('DELETE', `/pagos/${b.dataset.borrar}`), 'Pago eliminado'); $('#modal').close(); recargar();
  }));
}
async function formPago(id) {
  const lista = await api('GET', '/facturas');
  const f = lista.find((x) => String(x.id) === String(id));
  const saldo = f.valor - f.pagado;
  modal({
    titulo: `Registrar pago — ${f.numero}`,
    cuerpo: `<p class="ayuda" style="margin-top:0">${esc(f.cliente_nombre)} · ${periodo(f.periodo)} · saldo <b>${dinero(saldo)}</b>. Si el pago cubre el saldo y el contrato estaba suspendido automáticamente, el sitio y los correos se reactivan al instante.</p>
      <div class="campos">
        <label>Fecha<input type="date" name="fecha" value="${SIS.hoy}"></label>
        <label>Valor<input type="number" name="valor" min="1" step="any" value="${saldo}"></label>
        <label>Recibido en<select name="metodo">${opcionesMetodoPago()}</select></label>
        <label>Referencia / comprobante<input name="referencia"></label>
      </div>`,
    botones: [
      { texto: 'Cancelar' },
      { texto: 'Registrar pago', clase: 'primario', accion: async (d) => {
        const r = await api('POST', `/facturas/${id}/pagos`, d);
        toast(r.estado === 'pagada' ? `${r.numero} quedó pagada` : `Abono registrado. Saldo: ${dinero(r.valor - r.pagado)}`);
        recargar();
      } },
    ],
  });
}

function opcionesMetodoPago() {
  let propias = [];
  try { propias = JSON.parse(CFG.cuentas_pago || '[]').filter((c) => c.activo !== false).map((c) => c.entidad); } catch {}
  const resto = SIS.entidades_pago.filter((e) => !propias.includes(e));
  return `<optgroup label="Tus cuentas">${propias.map((e) => `<option>${esc(e)}</option>`).join('')}</optgroup>
    <optgroup label="Otros">${resto.map((e) => `<option>${esc(e)}</option>`).join('')}</optgroup>`;
}

// ---------- Clientes ----------
async function vClientes(v) {
  const lista = await api('GET', '/clientes');
  v.innerHTML = `${encabezado('Clientes', 'Personas y empresas a las que les prestas servicios.', '<button class="btn primario" id="bNuevo">+ Nuevo cliente</button>')}
  <div class="tabla-wrap">${lista.length ? `<table><thead><tr><th>Nombre</th><th>NIT / C.C.</th><th>Email</th><th>Teléfono</th><th class="num">Contratos</th><th></th></tr></thead>
  <tbody>${lista.map((c) => `<tr><td><b>${esc(c.nombre)}</b><div class="sec">${esc(c.ciudad || '')}</div></td><td>${esc(c.documento || '—')}</td><td>${esc(c.email || '—')}</td><td>${esc(c.telefono || '—')}</td><td class="num">${c.contratos}</td>
    <td class="num"><button class="btn chico" data-editar="${c.id}">Editar</button> <button class="btn chico fantasma" data-borrar="${c.id}">Eliminar</button></td></tr>`).join('')}</tbody></table>` : '<div class="vacio">Sin clientes todavía.</div>'}</div>`;
  $('#bNuevo').onclick = () => formCliente();
  $$('[data-editar]', v).forEach((b) => (b.onclick = () => formCliente(lista.find((c) => String(c.id) === b.dataset.editar))));
  $$('[data-borrar]', v).forEach((b) => (b.onclick = async () => {
    if (await confirmar('Eliminar cliente', 'Se eliminarán también sus contratos cancelados y su historial.', 'Eliminar', 'peligro')) {
      await accion(() => api('DELETE', `/clientes/${b.dataset.borrar}`), 'Cliente eliminado'); recargar();
    }
  }));
}
function formCliente(c = null, despues) {
  c = c || {};
  const campo = (n, t, extra = '') => `<label ${extra}>${t}<input name="${n}" value="${esc(c[n] || '')}"></label>`;
  modal({
    titulo: c.id ? 'Editar cliente' : 'Nuevo cliente',
    cuerpo: `<div class="campos">${campo('nombre', 'Nombre o razón social', 'class="ancho"')}${campo('documento', 'NIT / C.C.')}${campo('email', 'Email de facturación')}${campo('telefono', 'Teléfono')}${campo('ciudad', 'Ciudad')}${campo('direccion', 'Dirección', 'class="ancho"')}</div>`,
    botones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar', clase: 'primario', accion: async (d) => {
        if (c.id) await api('PUT', `/clientes/${c.id}`, d); else await api('POST', '/clientes', d);
        toast('Cliente guardado');
        if (despues) setTimeout(despues, 50); else recargar();
      } },
    ],
  });
}

// ---------- Registro ----------
async function vRegistro(v) {
  const ev = await api('GET', '/eventos');
  v.innerHTML = `${encabezado('Registro de actividad', 'Todo lo que la app ha hecho: facturas, pagos, correos, bloqueos.')}<div class="panel">${listaEventos(ev, true)}</div>`;
}
function listaEventos(ev, conCliente) {
  if (!ev.length) return '<div class="vacio">Sin actividad.</div>';
  return `<ul class="eventos">${ev.map((e) => `<li><span class="f">${esc(e.fecha)}</span><span class="t ${esc(e.tipo)}">${esc(e.tipo.replace(/_/g, ' '))}</span>
    <span>${conCliente && e.cliente_nombre ? `<a href="#contrato/${e.contrato_id}">${esc(e.cliente_nombre)}</a> — ` : ''}${esc(e.detalle)}</span></li>`).join('')}</ul>`;
}

// ---------- Configuración ----------
async function vConfig(v) {
  const c = await api('GET', '/config');
  const campo = (n, t, extra = '', tipo = 'input') => tipo === 'textarea'
    ? `<label ${extra}>${t}<textarea name="${n}">${esc(c[n])}</textarea></label>`
    : `<label ${extra}>${t}<input name="${n}" value="${esc(c[n])}"></label>`;
  v.innerHTML = `${encabezado('Configuración', 'Tus datos, medios de pago y preferencias de facturación.', '<button class="btn primario" id="bGuardar">Guardar cambios</button>')}
  <div class="panel" id="formCfg">
    <h3>Datos del emisor (aparecen en la cuenta de cobro)</h3>
    <div class="campos">${campo('emisor_nombre', 'Nombre o razón social')}${campo('emisor_documento', 'C.C. / NIT')}${campo('emisor_ciudad', 'Ciudad')}${campo('emisor_direccion', 'Dirección')}${campo('emisor_telefono', 'Teléfono')}${campo('emisor_email', 'Email')}</div>
    <h3 style="margin-top:22px">Medios de pago (aparecen en la cuenta de cobro y en los correos)</h3>
    <div id="cuentasPago"></div>
    <button type="button" class="btn chico" id="bAgregarCuenta">+ Agregar banco o billetera</button>
    <h3 style="margin-top:22px">Facturación</h3>
    <div class="campos">${campo('prefijo_factura', 'Prefijo de numeración')}${campo('moneda', 'Moneda (COP, USD…)')}
      ${campo('dias_aviso_previo', 'Días antes del vencimiento para enviar recordatorio (0 = no enviar)')}
      ${campo('subtitulo_cuenta', 'Subtítulo de la cuenta de cobro')}${campo('emisor_regimen', 'Régimen (bajo tu nombre)')}
      ${campo('nota_legal', 'Nota legal al pie', 'class="ancho"', 'textarea')}
      ${campo('mensaje_suspension', 'Mensaje de la página de suspensión', 'class="ancho"', 'textarea')}</div>
  </div>
  <div class="panel"><h3>Seguridad</h3>
    <p class="ayuda" style="margin-top:0">Cambia la contraseña con la que entras al panel. Al cambiarla se cierran las sesiones abiertas en otros dispositivos.</p>
    <button class="btn" id="bClaveCfg">Cambiar contraseña</button>
  </div>
  <div class="panel config-panel"><h3>Integraciones</h3>
    <p class="ayuda" style="margin-top:0">Las credenciales (SMTP, Google, Cloudflare, WHM) se configuran en el archivo <code>.env</code> del servidor por seguridad. Consulta el README para los pasos de cada una.</p>
    <div class="estado-sistema" style="font-size:13.5px;color:var(--tinta)">${$('#estadoSistema').innerHTML}</div>
  </div>`;
  let cuentas = [];
  try { cuentas = JSON.parse(c.cuentas_pago || '[]'); } catch { cuentas = []; }
  const opts = (lista, sel) => [...new Set([...lista, sel].filter(Boolean))].map((o) => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('');
  const pintar = () => {
    $('#cuentasPago').innerHTML = cuentas.length ? cuentas.map((k, i) => `
      <div class="cuenta-pago ${k.activo === false ? 'inactiva' : ''}" data-i="${i}">
        <label>Banco / billetera<select data-k="entidad">${opts(SIS.entidades_pago, k.entidad)}</select></label>
        <label>Tipo<select data-k="tipo">${opts(SIS.tipos_cuenta, k.tipo)}</select></label>
        <label>Número / celular / llave<input data-k="numero" value="${esc(k.numero || '')}"></label>
        <label>Titular<input data-k="titular" value="${esc(k.titular || '')}"></label>
        <label class="nota">Nota (opcional)<input data-k="nota" value="${esc(k.nota || '')}" placeholder="p.ej. enviar comprobante al WhatsApp"></label>
        <div class="cuenta-acciones">
          <label class="check"><input type="radio" name="_principal" data-k="principal" ${k.principal ? 'checked' : ''}> Preferido</label>
          <label class="check"><input type="checkbox" data-k="activo" ${k.activo !== false ? 'checked' : ''}> Mostrar</label>
          <button type="button" class="btn chico fantasma" data-quitar="${i}">Quitar</button>
        </div>
      </div>`).join('') : '<p class="ayuda">Agrega al menos un medio de pago.</p>';
    $$('.cuenta-pago [data-k]').forEach((el) => (el.onchange = el.oninput = () => {
      const i = Number(el.closest('.cuenta-pago').dataset.i), k = el.dataset.k;
      if (k === 'principal') cuentas.forEach((x, j) => (x.principal = j === i));
      else if (k === 'activo') { cuentas[i].activo = el.checked; el.closest('.cuenta-pago').classList.toggle('inactiva', !el.checked); }
      else cuentas[i][k] = el.value;
    }));
    $$('[data-quitar]').forEach((b) => (b.onclick = () => { cuentas.splice(Number(b.dataset.quitar), 1); pintar(); }));
  };
  pintar();
  $('#bAgregarCuenta').onclick = () => { cuentas.push({ entidad: 'Nequi', tipo: 'Depósito de bajo monto (celular)', numero: '', titular: '', nota: '', activo: true, principal: !cuentas.length }); pintar(); };
  $('#bClaveCfg').onclick = formClave;
  $('#bGuardar').onclick = async () => {
    const datos = Object.fromEntries(Object.entries(datosForm($('#formCfg'))).filter(([k]) => !k.startsWith('_')));
    datos.cuentas_pago = JSON.stringify(cuentas);
    CFG = await accion(() => api('PUT', '/config', datos), 'Configuración guardada');
  };
}

iniciar();
