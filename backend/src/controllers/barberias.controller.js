const barberiasService = require('../services/barberias.service');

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

// Controlador para POST /api/barberias
async function crear(req, res) {
  try {
    const barberia = await barberiasService.crearBarberia(req.body);

    return res.status(201).json({
      ok: true,
      mensaje: 'Barbería registrada correctamente (inactiva hasta vincular su administrador)',
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar la barbería');
  }
}

// Controlador para GET /api/barberias
async function listar(req, res) {
  try {
    const barberias = await barberiasService.listarBarberias();

    return res.status(200).json({
      ok: true,
      barberias,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar las barberías');
  }
}

// Controlador para GET /api/barberias/:id
async function obtenerPorId(req, res) {
  try {
    const barberia = await barberiasService.obtenerBarberiaPorId(req.params.id);

    return res.status(200).json({
      ok: true,
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar la barbería');
  }
}

// Controlador para PUT /api/barberias/:id
async function actualizar(req, res) {
  try {
    const barberia = await barberiasService.actualizarBarberia(req.params.id, req.body);

    return res.status(200).json({
      ok: true,
      mensaje: 'Barbería actualizada correctamente',
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar la barbería');
  }
}

// Controlador para POST /api/barberias/:id/administrador
async function registrarAdministrador(req, res) {
  try {
    const resultado = await barberiasService.registrarAdministradorPrincipal(
      req.params.id,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Administrador principal registrado correctamente (pendiente de activación)',
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el administrador principal');
  }
}

// Controlador para PATCH /api/barberias/:id/codigo
async function regenerarCodigo(req, res) {
  try {
    const barberia = await barberiasService.regenerarCodigoVinculacion(
      req.params.id,
      req.usuario
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Código de vinculación regenerado correctamente',
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al regenerar el código de vinculación');
  }
}

// Controlador para PATCH /api/barberias/:id/estado
async function cambiarEstado(req, res) {
  try {
    const barberia = await barberiasService.cambiarEstadoBarberia(
      req.params.id,
      req.body
    );

    const mensaje =
      Number(barberia.estado) === 1
        ? 'Barbería activada correctamente'
        : 'Barbería desactivada correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      barberia,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al cambiar el estado de la barbería');
  }
}

// Controlador para POST /api/barberias/:id/administrador/reemplazo
async function iniciarReemplazoAdmin(req, res) {
  try {
    const resultado = await barberiasService.iniciarReemplazoAdministrador(
      req.params.id,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje:
        'Reemplazo iniciado. El administrador actual se mantiene hasta que el nuevo active su cuenta y se confirme el reemplazo',
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al iniciar el reemplazo del administrador principal'
    );
  }
}

// Controlador para POST /api/barberias/:id/administrador/reemplazo/confirmar
async function confirmarReemplazoAdmin(req, res) {
  try {
    const resultado = await barberiasService.confirmarReemplazoAdministrador(
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Reemplazo del administrador principal confirmado correctamente',
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al confirmar el reemplazo del administrador principal'
    );
  }
}

module.exports = {
  crear,
  listar,
  obtenerPorId,
  actualizar,
  registrarAdministrador,
  regenerarCodigo,
  cambiarEstado,
  iniciarReemplazoAdmin,
  confirmarReemplazoAdmin,
};
