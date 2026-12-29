const nodemailer = require('nodemailer');

let transporteCache = null;

// Indica si el envío real de correos está habilitado por configuración
function emailHabilitado() {
  return String(process.env.EMAIL_ENABLED).trim().toLowerCase() === 'true';
}

// Obtiene el remitente configurado para los correos salientes
function obtenerRemitente() {
  return (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
}

// Crea y reutiliza el transporte SMTP únicamente cuando el envío está habilitado
function obtenerTransporte() {
  if (!emailHabilitado()) {
    return null;
  }

  if (transporteCache) {
    return transporteCache;
  }

  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = String(process.env.SMTP_SECURE).trim().toLowerCase() === 'true';
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASSWORD || '';

  if (!host || !user || !pass) {
    throw new Error(
      'Faltan variables SMTP obligatorias (SMTP_HOST, SMTP_USER, SMTP_PASSWORD)'
    );
  }

  transporteCache = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
  });

  return transporteCache;
}

module.exports = {
  emailHabilitado,
  obtenerRemitente,
  obtenerTransporte,
};
