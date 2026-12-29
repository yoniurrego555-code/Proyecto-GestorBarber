const bloqueosService = require('../services/bloqueos.service');
const { manejarError } = require('./empleados.controller');

// Controlador para GET /api/empleados/mis-bloqueos (solo Empleado/Barbero)
async function listarMisBloqueos(req, res) {
  try {
    const resultado = await bloqueosService.listarMisBloqueos(
      req.usuario.id_usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...resultado });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar sus bloqueos de horario'
    );
  }
}

// Controlador para POST /api/empleados/:id/bloqueos (solo Administrador)
async function crear(req, res) {
  try {
    const bloqueo = await bloqueosService.crearBloqueoEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );
    return res.status(201).json({
      ok: true,
      mensaje: 'Bloqueo temporal registrado correctamente',
      bloqueo,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al registrar el bloqueo temporal de horario'
    );
  }
}

// Controlador para GET /api/empleados/:id/bloqueos (solo Administrador)
async function listar(req, res) {
  try {
    const resultado = await bloqueosService.listarBloqueosEmpleadoAdmin(
      req.usuario.id_usuario,
      req.params.id,
      req.query
    );
    return res.status(200).json({ ok: true, ...resultado });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar los bloqueos temporales del empleado'
    );
  }
}

// Controlador para PATCH /api/empleados/:id/bloqueos/:idBloqueo/desactivar (solo Administrador)
async function desactivar(req, res) {
  try {
    const bloqueo = await bloqueosService.desactivarBloqueoEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.params.idBloqueo
    );
    return res.status(200).json({
      ok: true,
      mensaje: 'Bloqueo temporal desactivado correctamente',
      bloqueo,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al desactivar el bloqueo temporal de horario'
    );
  }
}

module.exports = {
  listarMisBloqueos,
  crear,
  listar,
  desactivar,
};
