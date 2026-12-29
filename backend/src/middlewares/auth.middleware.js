const jwt = require('jsonwebtoken');
const authModel = require('../models/auth.model');
const { validarEstadoYRol, formatearUsuario } = require('../services/auth.service');

// Verifica el JWT y comprueba el estado y rol actuales del usuario en la base de datos
async function verificarToken(req, res, next) {
  const encabezadoAuth = req.headers.authorization;

  if (!encabezadoAuth || !encabezadoAuth.startsWith('Bearer ')) {
    return res.status(401).json({
      ok: false,
      mensaje: 'Token de autenticación requerido',
    });
  }

  const token = encabezadoAuth.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      ok: false,
      mensaje: 'Token de autenticación requerido',
    });
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    console.error('Falta configurar JWT_SECRET en el entorno del servidor');
    return res.status(500).json({
      ok: false,
      mensaje: 'Configuración de autenticación incompleta en el servidor',
    });
  }

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret);
  } catch (error) {
    console.error('Error al verificar JWT:', error.name, error.message);

    const mensaje =
      error.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido';

    return res.status(401).json({
      ok: false,
      mensaje,
    });
  }

  try {
    const usuarioActual = await authModel.buscarUsuarioPorId(payload.id_usuario);

    if (!usuarioActual) {
      return res.status(401).json({
        ok: false,
        mensaje: 'Usuario no encontrado o token inválido',
      });
    }

    validarEstadoYRol(usuarioActual);

    req.usuario = formatearUsuario(usuarioActual);
    return next();
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error al verificar el usuario del token:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al validar la sesión',
    });
  }
}

// Verifica que el rol actual del usuario autenticado esté autorizado
function autorizarRoles(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.usuario || !rolesPermitidos.includes(req.usuario.rol)) {
      return res.status(403).json({
        ok: false,
        mensaje: 'No tiene permisos para realizar esta acción',
      });
    }

    return next();
  };
}

module.exports = {
  verificarToken,
  autorizarRoles,
};
