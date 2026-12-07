// Bloqueo / desbloqueo de Google Workspace.
// Métodos:
//  - directory: Admin SDK Directory API. Suspende los usuarios del dominio del cliente
//               (nunca el administrador suplantado, para poder reactivar después).
//               Requiere cuenta de servicio con delegación de dominio autorizada en la consola del cliente.
//  - reseller:  Reseller API. Suspende / reactiva la suscripción completa del cliente.
//               Solo si eres revendedor de Google Workspace.

const fs = require('fs');
const { JWT } = require('google-auth-library');

const SIM = () => String(process.env.MODO_SIMULACION ?? 'true') === 'true';

function credenciales() {
  const archivo = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
  if (!archivo || !fs.existsSync(archivo)) throw new Error('Falta GOOGLE_SERVICE_ACCOUNT_FILE (JSON de la cuenta de servicio)');
  return JSON.parse(fs.readFileSync(archivo, 'utf8'));
}

function cliente(subject, scopes) {
  const k = credenciales();
  return new JWT({ email: k.client_email, key: k.private_key, scopes, subject });
}

const DIR = 'https://admin.googleapis.com/admin/directory/v1';

async function listarUsuarios(api, dominio) {
  const usuarios = [];
  let pageToken;
  do {
    const qs = new URLSearchParams({ domain: dominio, maxResults: '500', ...(pageToken ? { pageToken } : {}) });
    const { data } = await api.request({ url: `${DIR}/users?${qs}` });
    usuarios.push(...(data.users || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return usuarios;
}

async function bloquear(c) {
  switch (c.gw_metodo) {
    case 'ninguno':
      return { detalle: 'Google Workspace no configurado' };
    case 'directory': {
      if (!c.gw_dominio || !c.gw_admin_email) throw new Error('Falta dominio o email de administrador de Workspace');
      if (SIM()) return { detalle: `[SIMULACIÓN] Suspender usuarios de ${c.gw_dominio} (excepto ${c.gw_admin_email})`, datos: { simulado: true } };
      const api = cliente(c.gw_admin_email, ['https://www.googleapis.com/auth/admin.directory.user']);
      const usuarios = await listarUsuarios(api, c.gw_dominio);
      const suspendidos = [];
      for (const u of usuarios) {
        if (u.suspended) continue;
        if (u.primaryEmail.toLowerCase() === c.gw_admin_email.toLowerCase()) continue;
        if (c.gw_excluir_admin && (u.isAdmin || u.isDelegatedAdmin)) continue;
        await api.request({ url: `${DIR}/users/${encodeURIComponent(u.primaryEmail)}`, method: 'PUT', data: { suspended: true } });
        suspendidos.push(u.primaryEmail);
      }
      return { detalle: `Workspace ${c.gw_dominio}: ${suspendidos.length} usuarios suspendidos`, datos: { suspendidos } };
    }
    case 'reseller': {
      if (!c.gw_customer_id || !c.gw_subscription_id) throw new Error('Falta customerId o subscriptionId');
      if (SIM()) return { detalle: `[SIMULACIÓN] Reseller: suspender suscripción ${c.gw_subscription_id}` };
      const api = cliente(process.env.GOOGLE_RESELLER_ADMIN, ['https://www.googleapis.com/auth/apps.order']);
      await api.request({
        url: `https://reseller.googleapis.com/apps/reseller/v1/customers/${c.gw_customer_id}/subscriptions/${c.gw_subscription_id}/suspend`,
        method: 'POST',
      });
      return { detalle: `Suscripción Workspace ${c.gw_subscription_id} suspendida` };
    }
    default:
      throw new Error(`Método Workspace desconocido: ${c.gw_metodo}`);
  }
}

async function desbloquear(c, datos = {}) {
  switch (c.gw_metodo) {
    case 'ninguno':
      return { detalle: 'Google Workspace no configurado' };
    case 'directory': {
      if (SIM() || datos.simulado) return { detalle: `[SIMULACIÓN] Reactivar usuarios de ${c.gw_dominio}` };
      const api = cliente(c.gw_admin_email, ['https://www.googleapis.com/auth/admin.directory.user']);
      const lista = datos.suspendidos || [];
      for (const email of lista) {
        await api.request({ url: `${DIR}/users/${encodeURIComponent(email)}`, method: 'PUT', data: { suspended: false } });
      }
      return { detalle: `Workspace ${c.gw_dominio}: ${lista.length} usuarios reactivados` };
    }
    case 'reseller': {
      if (SIM()) return { detalle: `[SIMULACIÓN] Reseller: reactivar suscripción ${c.gw_subscription_id}` };
      const api = cliente(process.env.GOOGLE_RESELLER_ADMIN, ['https://www.googleapis.com/auth/apps.order']);
      await api.request({
        url: `https://reseller.googleapis.com/apps/reseller/v1/customers/${c.gw_customer_id}/subscriptions/${c.gw_subscription_id}/activate`,
        method: 'POST',
      });
      return { detalle: `Suscripción Workspace ${c.gw_subscription_id} reactivada` };
    }
    default:
      throw new Error(`Método Workspace desconocido: ${c.gw_metodo}`);
  }
}

module.exports = { bloquear, desbloquear };
