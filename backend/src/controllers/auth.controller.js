const authService = require('../services/auth.service');
const clientesModel = require('../models/clientes.model');

// Controlador para POST /api/auth/login
async function login(req, res) {
  try {
    const { correo, password } = req.body || {};

    if (
      typeof correo !== 'string' ||
      typeof password !== 'string' ||
      !correo.trim() ||
      !password
    ) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Debe ingresar correo y contraseña',
      });
    }

    const resultado = await authService.iniciarSesion(correo, password);

    return res.status(200).json({
      ok: true,
      mensaje: 'Inicio de sesión exitoso',
      token: resultado.token,
      usuario: resultado.usuario,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error en login:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al iniciar sesión',
    });
  }
}

// Controlador para GET /api/auth/perfil
async function obtenerPerfil(req, res) {
  try {
    const respuesta = {
      ok: true,
      usuario: req.usuario,
    };

    if (req.usuario.rol === 'Cliente') {
      respuesta.barberia_vinculada =
        await clientesModel.obtenerBarberiaVinculadaPorUsuarioId(req.usuario.id_usuario);
    }

    return res.status(200).json(respuesta);
  } catch (error) {
    console.error('Error al consultar perfil:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al consultar el perfil',
    });
  }
}

// Controlador para POST /api/auth/registro-cliente
async function registroCliente(req, res) {
  try {
    const resultado = await authService.registrarCliente(req.body);

    return res.status(201).json({
      ok: true,
      mensaje:
        'Cliente registrado correctamente. Verifique y active su cuenta para iniciar sesión',
      ...resultado,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error en registro de cliente:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al registrar el cliente',
    });
  }
}

// Controlador para POST /api/auth/activar-cuenta
async function activarCuenta(req, res) {
  try {
    const { token, password } = req.body || {};

    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Debe enviar el token de activación',
      });
    }

    const usuario = await authService.activarCuenta(token, password);

    return res.status(200).json({
      ok: true,
      mensaje: 'Cuenta activada correctamente. Ya puede iniciar sesión',
      usuario,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error al activar cuenta:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al activar la cuenta',
    });
  }
}

// Controlador para POST /api/auth/recuperar-password
async function recuperarPassword(req, res) {
  try {
    const { correo } = req.body || {};

    if (typeof correo !== 'string' || !correo.trim()) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Debe ingresar un correo electrónico',
      });
    }

    await authService.solicitarRecuperacionPassword(correo);

    return res.status(200).json({
      ok: true,
      mensaje:
        'Si el correo electrónico se encuentra registrado y activo, recibirás instrucciones para restablecer tu contraseña',
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error al solicitar recuperación de contraseña:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al procesar la solicitud',
    });
  }
}

// Controlador para POST /api/auth/restablecer-password
async function restablecerPassword(req, res) {
  try {
    const { token, password } = req.body || {};

    if (
      typeof token !== 'string' ||
      typeof password !== 'string' ||
      !token.trim() ||
      !password
    ) {
      return res.status(400).json({
        ok: false,
        mensaje: 'Debe enviar el token de recuperación y la nueva contraseña',
      });
    }

    await authService.restablecerPassword(token, password);

    return res.status(200).json({
      ok: true,
      mensaje: 'Contraseña restablecida correctamente. Ya puede iniciar sesión',
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error al restablecer contraseña:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al restablecer la contraseña',
    });
  }
}

// Controlador para PUT /api/auth/perfil
async function actualizarPerfil(req, res) {
  try {
    const usuario = await authService.actualizarPerfil(req.usuario.id_usuario, req.body);

    return res.status(200).json({
      ok: true,
      mensaje: 'Perfil actualizado correctamente',
      usuario,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        ok: false,
        mensaje: error.message,
      });
    }

    console.error('Error al actualizar perfil:', error.message);
    return res.status(500).json({
      ok: false,
      mensaje: 'Error interno al actualizar el perfil',
    });
  }
}

module.exports = {
  login,
  obtenerPerfil,
  actualizarPerfil,
  registroCliente,
  activarCuenta,
  recuperarPassword,
  restablecerPassword,
};
