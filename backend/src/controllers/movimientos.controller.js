const movimientosService = require('../services/movimientos.service');
const { manejarError } = require('./empleados.controller');

// Controlador para POST /api/productos/movimientos
async function registrar(req, res) {
  try {
    const movimiento = await movimientosService.registrarMovimiento(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Movimiento de inventario registrado y existencias actualizadas',
      movimiento,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al registrar el movimiento de inventario'
    );
  }
}

// Controlador para GET /api/productos/movimientos y GET /api/productos/:id/movimientos
async function listar(req, res) {
  try {
    const idProductoParam = req.params.id !== undefined ? req.params.id : null;
    const resultado = await movimientosService.listarMovimientos(
      req.usuario.id_usuario,
      req.query,
      idProductoParam
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar los movimientos de inventario'
    );
  }
}

module.exports = {
  registrar,
  listar,
};
