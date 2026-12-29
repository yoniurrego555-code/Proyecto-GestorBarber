const adminClientesService = require('../services/adminClientes.service');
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

// Controlador para GET /api/admin/clientes
async function listar(req, res) {
  try {
    const resultado = await adminClientesService.listarClientesBarberia(
      req.usuario.id_usuario,
      {
        buscar: req.query.buscar,
        estado: req.query.estado,
      }
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar los clientes');
  }
}

// Controlador para GET /api/admin/clientes/:id
async function obtenerDetalle(req, res) {
  try {
    const resultado = await adminClientesService.obtenerDetalleClienteBarberia(
      req.usuario.id_usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el cliente');
  }
}

// Controlador para POST /api/admin/clientes
async function registrar(req, res) {
  try {
    const resultado = await adminClientesService.registrarClienteDesdeAdmin(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje:
        'Cliente registrado correctamente y vinculado a la barbería. Queda pendiente la activación de su cuenta',
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el cliente');
  }
}

// Controlador para PATCH /api/admin/clientes/:id/estado
async function cambiarEstado(req, res) {
  try {
    const resultado = await adminClientesService.cambiarEstadoClienteBarberia(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    const mensaje =
      resultado.vinculacion.estado === 'activa'
        ? 'Cliente reactivado correctamente en la barbería'
        : 'Cliente desactivado correctamente en la barbería';

    return res.status(200).json({
      ok: true,
      mensaje,
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al cambiar el estado del cliente en la barbería'
    );
  }
}

// Controlador para GET /api/admin/clientes/:id/historial
async function obtenerHistorial(req, res) {
  try {
    const resultado = await historialService.obtenerHistorialClienteParaAdmin(
      req.usuario.id_usuario,
      req.params.id,
      req.query
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar el historial del cliente'
    );
  }
}

module.exports = {
  listar,
  obtenerDetalle,
  registrar,
  cambiarEstado,
  obtenerHistorial,
};
