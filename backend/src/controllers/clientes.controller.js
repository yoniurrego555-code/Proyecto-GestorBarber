const clientesService = require('../services/clientes.service');
const historialService = require('../services/historial.service');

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

// Controlador para GET /api/clientes/barberia/consultar?codigo=...
async function consultarBarberia(req, res) {
  try {
    const barberia = await clientesService.consultarBarberiaPorCodigo(req.query.codigo);

    return res.status(200).json({
      ok: true,
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar la barbería');
  }
}

// Controlador para POST /api/clientes/barberia/vincular
async function vincularBarberia(req, res) {
  try {
    const { codigo_vinculacion } = req.body || {};
    const { vinculo, revinculado } = await clientesService.vincularBarberiaPorCodigo(
      req.usuario.id_usuario,
      codigo_vinculacion
    );

    return res.status(revinculado ? 200 : 201).json({
      ok: true,
      mensaje: revinculado
        ? 'Revinculación con la barbería realizada correctamente'
        : 'Vinculación con la barbería realizada correctamente',
      vinculacion: vinculo,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al vincular con la barbería');
  }
}

// Controlador para POST /api/clientes/barberia/desvincular
async function desvincularBarberia(req, res) {
  try {
    const resultado = await clientesService.desvincularBarberiaActual(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Desvinculación de la barbería realizada correctamente',
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al desvincular de la barbería');
  }
}

// Controlador para POST /api/clientes/hijos
async function registrarHijo(req, res) {
  try {
    const hijo = await clientesService.registrarHijo(req.usuario.id_usuario, req.body);

    return res.status(201).json({
      ok: true,
      mensaje: 'Hijo registrado correctamente',
      hijo,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el hijo');
  }
}

// Controlador para GET /api/clientes/hijos
async function listarHijos(req, res) {
  try {
    const hijos = await clientesService.listarHijos(req.usuario.id_usuario);

    return res.status(200).json({
      ok: true,
      hijos,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar los hijos');
  }
}

// Controlador para GET /api/clientes/hijos/:id
async function obtenerHijo(req, res) {
  try {
    const hijo = await clientesService.obtenerHijoPorId(
      req.usuario.id_usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      hijo,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el hijo');
  }
}

// Controlador para PUT /api/clientes/hijos/:id
async function editarHijo(req, res) {
  try {
    const hijo = await clientesService.editarHijo(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Datos del hijo actualizados correctamente',
      hijo,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar los datos del hijo');
  }
}

// Controlador para PATCH /api/clientes/hijos/:id/estado
async function cambiarEstadoHijo(req, res) {
  try {
    const resultado = await clientesService.cambiarEstadoHijo(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    const mensaje =
      Number(resultado.hijo.estado) === 1
        ? 'Hijo reactivado correctamente'
        : 'Hijo desactivado correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al cambiar el estado del hijo');
  }
}

// Controlador para GET /api/clientes/historial
async function obtenerHistorial(req, res) {
  try {
    const historial = await historialService.obtenerHistorialCliente(
      req.usuario.id_usuario,
      req.query
    );

    return res.status(200).json({
      ok: true,
      historial,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el historial');
  }
}

module.exports = {
  consultarBarberia,
  vincularBarberia,
  desvincularBarberia,
  registrarHijo,
  listarHijos,
  obtenerHijo,
  editarHijo,
  cambiarEstadoHijo,
  obtenerHistorial,
};
