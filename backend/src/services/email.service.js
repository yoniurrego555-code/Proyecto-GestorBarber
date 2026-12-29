const {
  emailHabilitado,
  obtenerRemitente,
  obtenerTransporte,
} = require('../config/email');

// Escapa caracteres especiales para evitar inyección HTML en las plantillas
function escaparHtml(valor) {
  return String(valor || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function obtenerUrlBase() {
  const url = (process.env.APP_URL || 'http://localhost:3000').trim();
  return url.replace(/\/+$/, '');
}

// Función general reutilizable para enviar correos electrónicos
async function enviarCorreo({ para, asunto, texto, html }) {
  if (typeof para !== 'string' || !para.trim()) {
    throw new Error('El destinatario del correo es obligatorio');
  }

  if (typeof asunto !== 'string' || !asunto.trim()) {
    throw new Error('El asunto del correo es obligatorio');
  }

  if (!texto && !html) {
    throw new Error('El correo debe incluir contenido en texto o HTML');
  }

  if (!emailHabilitado()) {
    console.log(`[EMAIL DESHABILITADO] Envío omitido | Asunto: ${asunto.trim()}`);
    return {
      enviado: false,
      simulado: true,
      motivo: 'EMAIL_ENABLED está deshabilitado',
    };
  }

  const remitente = obtenerRemitente();
  if (!remitente) {
    throw new Error('Falta configurar EMAIL_FROM o SMTP_USER para enviar correos');
  }

  const transporte = obtenerTransporte();
  const info = await transporte.sendMail({
    from: remitente,
    to: para.trim(),
    subject: asunto.trim(),
    text: texto,
    html,
  });

  return {
    enviado: true,
    simulado: false,
    messageId: info.messageId,
  };
}

// Plantilla para activación de cuenta pendiente (token de un solo uso)
function construirPlantillaActivacion({ nombres, enlaceActivacion, horasVigencia = 1 }) {
  const nombreSeguro = escaparHtml(nombres || 'usuario');
  const enlaceSeguro = escaparHtml(enlaceActivacion);
  const textoHoras = horasVigencia === 1 ? '1 hora' : `${horasVigencia} horas`;

  const asunto = 'Activa tu cuenta en GestorBarber';
  const texto = [
    `Hola ${nombres || 'usuario'},`,
    '',
    'Tu cuenta en GestorBarber está pendiente de activación.',
    `Para establecer tu contraseña y activar tu acceso, abre el siguiente enlace (válido por ${textoHoras} y de un solo uso):`,
    enlaceActivacion,
    '',
    'Si no esperabas este correo, puedes ignorarlo.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
      <h2>Activa tu cuenta en GestorBarber</h2>
      <p>Hola <strong>${nombreSeguro}</strong>,</p>
      <p>Tu cuenta en GestorBarber está pendiente de activación. Usa el siguiente botón para establecer tu contraseña y activar tu acceso:</p>
      <p>
        <a href="${enlaceSeguro}" style="display:inline-block;padding:10px 18px;background:#1f2937;color:#fff;text-decoration:none;border-radius:4px;">
          Activar cuenta
        </a>
      </p>
      <p>Este enlace es de un solo uso y vence en <strong>${textoHoras}</strong>.</p>
      <p style="font-size:12px;color:#666;">Si el botón no funciona, copia y pega este enlace en tu navegador:<br>${enlaceSeguro}</p>
      <p style="font-size:12px;color:#666;">Si no esperabas este correo, puedes ignorarlo.</p>
    </div>
  `.trim();

  return { asunto, texto, html };
}

// Plantilla para recuperación de contraseña
function construirPlantillaRecuperacion({ nombres, enlaceRecuperacion, horasVigencia = 1 }) {
  const nombreSeguro = escaparHtml(nombres || 'usuario');
  const enlaceSeguro = escaparHtml(enlaceRecuperacion);
  const textoHoras = horasVigencia === 1 ? '1 hora' : `${horasVigencia} horas`;

  const asunto = 'Recuperación de contraseña - GestorBarber';
  const texto = [
    `Hola ${nombres || 'usuario'},`,
    '',
    'Recibimos una solicitud para restablecer tu contraseña en GestorBarber.',
    `Abre el siguiente enlace para definir una nueva contraseña (válido por ${textoHoras} y de un solo uso):`,
    enlaceRecuperacion,
    '',
    'Si no solicitaste este cambio, ignora este correo.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #222; line-height: 1.5;">
      <h2>Recuperación de contraseña</h2>
      <p>Hola <strong>${nombreSeguro}</strong>,</p>
      <p>Recibimos una solicitud para restablecer tu contraseña en GestorBarber. Usa el siguiente botón para definir una nueva contraseña:</p>
      <p>
        <a href="${enlaceSeguro}" style="display:inline-block;padding:10px 18px;background:#1f2937;color:#fff;text-decoration:none;border-radius:4px;">
          Restablecer contraseña
        </a>
      </p>
      <p>Este enlace es de un solo uso y vence en <strong>${textoHoras}</strong>.</p>
      <p style="font-size:12px;color:#666;">Si el botón no funciona, copia y pega este enlace en tu navegador:<br>${enlaceSeguro}</p>
      <p style="font-size:12px;color:#666;">Si no solicitaste este cambio, ignora este correo.</p>
    </div>
  `.trim();

  return { asunto, texto, html };
}

// Envía el correo de activación construyendo el enlace a partir de APP_URL
async function enviarCorreoActivacion({ para, nombres, token, horasVigencia = 1 }) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('El token de activación es obligatorio');
  }

  const enlaceActivacion = `${obtenerUrlBase()}/activar-cuenta?token=${encodeURIComponent(token.trim())}`;
  const plantilla = construirPlantillaActivacion({ nombres, enlaceActivacion, horasVigencia });

  return enviarCorreo({ para, ...plantilla });
}

// Envía el correo de recuperación de contraseña construyendo el enlace a partir de APP_URL
async function enviarCorreoRecuperacion({ para, nombres, token, horasVigencia = 1 }) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('El token de recuperación es obligatorio');
  }

  const enlaceRecuperacion = `${obtenerUrlBase()}/restablecer-password?token=${encodeURIComponent(token.trim())}`;
  const plantilla = construirPlantillaRecuperacion({ nombres, enlaceRecuperacion, horasVigencia });

  return enviarCorreo({ para, ...plantilla });
}

module.exports = {
  enviarCorreo,
  construirPlantillaActivacion,
  construirPlantillaRecuperacion,
  enviarCorreoActivacion,
  enviarCorreoRecuperacion,
};
