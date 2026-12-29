const ventasService = require('../services/ventas.service');
const { manejarError } = require('./empleados.controller');

// Controlador para POST /api/ventas
async function registrar(req, res) {
  try {
    const venta = await ventasService.registrarVenta(req.usuario, req.body);

    return res.status(201).json({
      ok: true,
      mensaje: 'Venta registrada correctamente',
      venta,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar la venta');
  }
}

// Controlador para GET /api/ventas
async function listar(req, res) {
  try {
    const resultado = await ventasService.listarVentas(req.usuario, req.query);

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar las ventas');
  }
}

// Controlador para GET /api/ventas/:id
async function obtenerPorId(req, res) {
  try {
    const venta = await ventasService.obtenerVentaPorId(
      req.usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      venta,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar la venta');
  }
}

// Controlador para PATCH /api/ventas/:id/anular
async function anular(req, res) {
  try {
    const venta = await ventasService.anularVenta(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje:
        'Venta anulada correctamente y existencias devueltas al inventario',
      venta,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al anular la venta');
  }
}

// Controlador para GET /api/ventas/:id/comprobante
async function obtenerComprobante(req, res) {
  try {
    const comprobante = await ventasService.obtenerComprobanteVenta(
      req.usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      comprobante,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar el comprobante de la venta'
    );
  }
}

module.exports = {
  registrar,
  listar,
  obtenerPorId,
  obtenerComprobante,
  anular,
};
