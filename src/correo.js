// Envío de correos (cuentas de cobro, recordatorios y avisos de suspensión) vía SMTP.
// Si SMTP no está configurado, solo se registra en el log.
const nodemailer = require('nodemailer');
const { log } = require('./db');

let transporte = null;
function smtp() {
  if (!process.env.SMTP_HOST) return null;
  if (!transporte) {
    transporte = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_PORT) === '465',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporte;
}

async function enviar({ para, asunto, html, contrato_id }) {
  if (!para) { log(contrato_id, 'correo', `Sin email del cliente: "${asunto}" no enviado`); return false; }
  const t = smtp();
  if (!t) { log(contrato_id, 'correo', `SMTP no configurado — no se envió "${asunto}" a ${para}`); return false; }
  try {
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: para, subject: asunto, html });
    log(contrato_id, 'correo', `Enviado "${asunto}" a ${para}`);
    return true;
  } catch (e) {
    log(contrato_id, 'error', `Correo a ${para}: ${e.message}`);
    return false;
  }
}

module.exports = { enviar };
