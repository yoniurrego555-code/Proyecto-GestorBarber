const horariosService = require('../services/horarios.service');
const { manejarError } = require('./empleados.controller');

// Controlador para GET /api/empleados/mi-horario (solo Empleado/Barbero)
async function obtenerMiHorario(req, res) {
  try {
    const resultado = await horariosService.obtenerMiHorario(req.usuario.id_usuario);

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar su horario laboral');
  }
}

// Controlador para POST /api/empleados/:id/horarios
async function crear(req, res) {
  try {
    const horario = await horariosService.crearHorarioEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Horario laboral registrado correctamente',
      horario,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el horario laboral');
  }
}

// Controlador para GET /api/empleados/:id/horarios
async function listar(req, res) {
  try {
    const resultado = await horariosService.listarHorariosEmpleadoAdmin(
      req.usuario.id_usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar los horarios laborales');
  }
}

// Controlador para PUT /api/empleados/:id/horarios/:idHorario
async function actualizar(req, res) {
  try {
    const horario = await horariosService.actualizarHorarioEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.params.idHorario,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Horario laboral actualizado correctamente',
      horario,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar el horario laboral');
  }
}

// Controlador para PATCH /api/empleados/:id/horarios/:idHorario/estado
async function cambiarEstado(req, res) {
  try {
    const horario = await horariosService.cambiarEstadoHorarioEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.params.idHorario,
      req.body
    );

    const mensaje =
      Number(horario.estado) === 1
        ? 'Horario laboral activado correctamente'
        : 'Horario marcado como descanso/inactivo correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      horario,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al cambiar el estado del horario laboral'
    );
  }
}

// Controlador para DELETE /api/empleados/:id/horarios/:idHorario
async function eliminar(req, res) {
  try {
    const horario = await horariosService.eliminarHorarioEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.params.idHorario
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Horario laboral eliminado correctamente',
      horario,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al eliminar el horario laboral');
  }
}

module.exports = {
  obtenerMiHorario,
  crear,
  listar,
  actualizar,
  cambiarEstado,
  eliminar,
};
