const suscripcionesService = require('../services/suscripciones.service');

function manejarError(res, error, mensajePorDefecto) {
  if (error.status) {
    return res.status(error.status).json({
      ok: false,
      mensaje: error.message,
    });
  }

  console.error(`${mensajePorDefecto}:`, error.message);
  return res.status(500).json({
    ok: false,
    mensaje: mensajePorDefecto,
  });
}

// Controlador para POST /api/barberias/:id/suscripciones
async function registrar(req, res) {
  try {
    const resultado = await suscripcionesService.registrarPagoSuscripcion(
      req.params.id,
      req.body,
      req.usuario.id_usuario
    );

    let mensaje = resultado.renovacion
      ? 'Renovación de suscripción registrada correctamente'
      : 'Pago de suscripción registrado correctamente';

    if (resultado.barberia.activada_en_este_pago) {
      mensaje += ' y barbería activada';
    } else if (resultado.barberia.estado === 0) {
      mensaje += '. La barbería permanece inactiva';
    }

    return res.status(201).json({
      ok: true,
      mensaje,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar la suscripción');
  }
}

// Controlador para GET /api/barberias/:id/suscripciones
async function listar(req, res) {
  try {
    const resultado = await suscripcionesService.obtenerHistorialSuscripciones(req.params.id);

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar las suscripciones');
  }
}

module.exports = {
  registrar,
  listar,
};
