const productosService = require('../services/productos.service');
const { manejarError } = require('./empleados.controller');

// Controlador para GET /api/productos
async function listar(req, res) {
  try {
    const resultado = await productosService.listarProductos(req.usuario, {
      buscar: req.query.buscar,
      tipo_producto: req.query.tipo_producto,
      estado: req.query.estado,
      stock_bajo: req.query.stock_bajo,
    });

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar los productos');
  }
}

// Controlador para GET /api/productos/:id
async function obtenerPorId(req, res) {
  try {
    const producto = await productosService.obtenerProductoPorId(
      req.usuario,
      req.params.id
    );

    return res.status(200).json({
      ok: true,
      producto,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el producto');
  }
}

// Controlador para POST /api/productos
async function registrar(req, res) {
  try {
    const producto = await productosService.registrarProducto(
      req.usuario.id_usuario,
      req.body
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Producto registrado correctamente',
      producto,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar el producto');
  }
}

// Controlador para PUT /api/productos/:id
async function actualizar(req, res) {
  try {
    const producto = await productosService.actualizarProducto(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Producto actualizado correctamente',
      producto,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al actualizar el producto');
  }
}

// Controlador para PATCH /api/productos/:id/estado
async function cambiarEstado(req, res) {
  try {
    const producto = await productosService.cambiarEstadoProducto(
      req.usuario.id_usuario,
      req.params.id,
      req.body
    );

    const mensaje =
      Number(producto.estado) === 1
        ? 'Producto reactivado correctamente'
        : 'Producto desactivado correctamente';

    return res.status(200).json({
      ok: true,
      mensaje,
      producto,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al cambiar el estado del producto'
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
