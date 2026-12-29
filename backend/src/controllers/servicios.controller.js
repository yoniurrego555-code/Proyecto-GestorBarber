const serviciosService = require('../services/servicios.service');
const { manejarError } = require('./empleados.controller');

// Controlador para GET /api/servicios
async function listar(req, res) {
  try {
    const resultado = await serviciosService.listarServicios(req.usuario, {
      buscar: req.query.buscar,
      estado: req.query.estado,
    });

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar los servicios');
  }
}

// Controlador para GET /api/servicios/:id
async function obtenerPorId(req, res) {
  try {
    const servicio = await serviciosService.obtenerServicioPorId(
      req.usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      servicio,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el servicio');
  }
}

// Controlador para POST /api/servicios
async function registrar(req, res) {
  try {
    const servicio = await serviciosService.registrarServicio(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Servicio registrado correctamente',
      servicio,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el servicio');
  }
}

// Controlador para PUT /api/servicios/:id
async function actualizar(req, res) {
  try {
    const servicio = await serviciosService.actualizarServicio(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Servicio actualizado correctamente',
      servicio,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar el servicio');
  }
}

// Controlador para PATCH /api/servicios/:id/estado
async function cambiarEstado(req, res) {
  try {
    const servicio = await serviciosService.cambiarEstadoServicio(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    const mensaje =
      Number(servicio.estado) === 1
        ? 'Servicio reactivado correctamente'
        : 'Servicio desactivado correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      servicio,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al cambiar el estado del servicio'
    );
  }
}

module.exports = {
  listar,
  obtenerPorId,
  registrar,
  actualizar,
  cambiarEstado,
};
