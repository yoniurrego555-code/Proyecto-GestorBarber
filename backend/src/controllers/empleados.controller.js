const empleadosService = require('../services/empleados.service');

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

// Controlador para POST /api/empleados
async function registrar(req, res) {
  try {
    const empleado = await empleadosService.registrarEmpleado(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje:
        'Empleado registrado correctamente. Queda pendiente la activación de su cuenta',
      empleado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el empleado');
  }
}

// Controlador para GET /api/empleados
async function listar(req, res) {
  try {
    const resultado = await empleadosService.listarEmpleados(req.usuario.id_usuario, {
      buscar: req.query.buscar,
      estado: req.query.estado,
    });

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar los empleados');
  }
}

// Controlador para GET /api/empleados/:id
async function obtenerPorId(req, res) {
  try {
    const empleado = await empleadosService.obtenerEmpleadoPorId(
      req.usuario.id_usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      empleado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el empleado');
  }
}

// Controlador para PUT /api/empleados/:id
async function actualizar(req, res) {
  try {
    const empleado = await empleadosService.actualizarEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Empleado actualizado correctamente',
      empleado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar el empleado');
  }
}

// Controlador para PATCH /api/empleados/:id/estado
async function cambiarEstado(req, res) {
  try {
    const resultado = await empleadosService.cambiarEstadoEmpleado(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    const mensaje =
      Number(resultado.empleado.estado) === 1
        ? 'Empleado reactivado correctamente'
        : resultado.citas_reasignadas > 0
          ? `Empleado desactivado correctamente y ${resultado.citas_reasignadas} cita(s) activa(s) reasignada(s)`
          : 'Empleado desactivado correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al cambiar el estado del empleado'
    );
  }
}

module.exports = {
  manejarError,
  registrar,
  listar,
  obtenerPorId,
  actualizar,
  cambiarEstado,
};
