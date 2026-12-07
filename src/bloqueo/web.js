// Bloqueo / desbloqueo del sitio web de un contrato.
// Métodos:
//  - killswitch: el sitio del cliente consulta /api/estado/:token (snippet PHP/WordPress/JS).
//                No requiere llamada remota: basta con que el contrato quede "suspendido".
//  - cloudflare: apunta los registros DNS del dominio (raíz y www) a la IP de esta app,
//                que muestra la página de suspensión. Guarda los registros originales para restaurarlos.
//  - whm:        suspende / reactiva la cuenta de hosting cPanel vía API de WHM.

const SIM = () => String(process.env.MODO_SIMULACION ?? 'true') === 'true';

async function cf(path, opts = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
  const j = await r.json();
  if (!j.success) throw new Error(`Cloudflare: ${JSON.stringify(j.errors)}`);
  return j.result;
}

async function whm(funcion, params) {
  const host = process.env.WHM_HOST;
  const qs = new URLSearchParams({ 'api.version': '1', ...params });
  const r = await fetch(`https://${host}:2087/json-api/${funcion}?${qs}`, {
    headers: { Authorization: `whm ${process.env.WHM_USUARIO}:${process.env.WHM_TOKEN}` },
  });
  const j = await r.json();
  if (j?.metadata?.result !== 1) throw new Error(`WHM: ${j?.metadata?.reason || 'error desconocido'}`);
  return j;
}

async function bloquear(c) {
  switch (c.web_metodo) {
    case 'ninguno':
      return { detalle: 'Sitio web sin método de bloqueo configurado' };
    case 'killswitch':
      return { detalle: `Kill-switch activado para ${c.dominio || 'el sitio'} (token ${c.token.slice(0, 6)}…)` };
    case 'cloudflare': {
      if (!c.cf_zone_id || !c.dominio) throw new Error('Falta Zone ID o dominio de Cloudflare');
      const ip = process.env.IP_SUSPENSION;
      if (SIM()) return { detalle: `[SIMULACIÓN] DNS de ${c.dominio} y www → ${ip || '(IP_SUSPENSION)'}`, datos: { simulado: true } };
      if (!ip) throw new Error('Falta IP_SUSPENSION en .env');
      const nombres = [c.dominio, `www.${c.dominio}`];
      const registros = (await cf(`/zones/${c.cf_zone_id}/dns_records?per_page=100`))
        .filter((r) => nombres.includes(r.name) && ['A', 'AAAA', 'CNAME'].includes(r.type));
      const originales = registros.map(({ id, type, name, content, proxied, ttl }) => ({ id, type, name, content, proxied, ttl }));
      for (const r of registros) {
        if (r.type === 'AAAA') {
          await cf(`/zones/${c.cf_zone_id}/dns_records/${r.id}`, { method: 'DELETE' });
        } else {
          await cf(`/zones/${c.cf_zone_id}/dns_records/${r.id}`, {
            method: 'PUT',
            body: JSON.stringify({ type: 'A', name: r.name, content: ip, proxied: true, ttl: 1, comment: 'Suspendido por falta de pago' }),
          });
        }
      }
      return { detalle: `DNS de ${c.dominio} redirigido a página de suspensión (${registros.length} registros)`, datos: { originales } };
    }
    case 'whm': {
      if (!c.whm_usuario) throw new Error('Falta usuario cPanel');
      if (SIM()) return { detalle: `[SIMULACIÓN] WHM suspendacct ${c.whm_usuario}` };
      await whm('suspendacct', { user: c.whm_usuario, reason: 'Falta de pago' });
      return { detalle: `Cuenta cPanel ${c.whm_usuario} suspendida` };
    }
    default:
      throw new Error(`Método web desconocido: ${c.web_metodo}`);
  }
}

async function desbloquear(c, datos = {}) {
  switch (c.web_metodo) {
    case 'ninguno':
      return { detalle: 'Sitio web sin método de bloqueo configurado' };
    case 'killswitch':
      return { detalle: `Kill-switch desactivado para ${c.dominio || 'el sitio'}` };
    case 'cloudflare': {
      if (SIM() || datos.simulado) return { detalle: `[SIMULACIÓN] DNS de ${c.dominio} restaurado` };
      const originales = datos.originales || [];
      for (const r of originales) {
        const cuerpo = JSON.stringify({ type: r.type, name: r.name, content: r.content, proxied: r.proxied, ttl: r.ttl });
        if (r.type === 'AAAA') await cf(`/zones/${c.cf_zone_id}/dns_records`, { method: 'POST', body: cuerpo });
        else await cf(`/zones/${c.cf_zone_id}/dns_records/${r.id}`, { method: 'PUT', body: cuerpo });
      }
      return { detalle: `DNS de ${c.dominio} restaurado (${originales.length} registros)` };
    }
    case 'whm': {
      if (SIM()) return { detalle: `[SIMULACIÓN] WHM unsuspendacct ${c.whm_usuario}` };
      await whm('unsuspendacct', { user: c.whm_usuario });
      return { detalle: `Cuenta cPanel ${c.whm_usuario} reactivada` };
    }
    default:
      throw new Error(`Método web desconocido: ${c.web_metodo}`);
  }
}

module.exports = { bloquear, desbloquear };
