const pool = require('../config/db');

// Registra un movimiento de inventario dentro de la misma transacción que actualiza productos.stock_actual
async function crearMovimiento(
  {
    id_producto,
    id_usuario,
    id_detalle_venta = null,
    tipo_movimiento,
    cantidad,
    stock_anterior,
    stock_resultante,
    motivo,
  },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO movimientos_inventario (
      id_producto,
      id_usuario,
      id_detalle_venta,
      tipo_movimiento,
      cantidad,
      stock_anterior,
      stock_resultante,
      motivo,
      fecha_movimiento
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      id_producto,
      id_usuario,
      id_detalle_venta,
      tipo_movimiento,
      cantidad,
      stock_anterior,
      stock_resultante,
      motivo,
    ]
  );

  return resultado.insertId;
}

// Consulta un movimiento por ID incluyendo datos del producto y usuario responsable
async function buscarMovimientoPorIdYBarberia(
  idMovimiento,
  idBarberia,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT
      m.id_movimiento,
      m.id_producto,
      p.nombre AS producto_nombre,
      p.unidad_medida,
      p.tipo_producto,
      p.stock_actual,
      p.stock_minimo,
      m.id_usuario,
      CONCAT(u.nombres, ' ', u.apellidos) AS usuario_nombre,
      m.id_detalle_venta,
      m.tipo_movimiento,
      m.cantidad,
      m.stock_anterior,
      m.stock_resultante,
      m.motivo,
      m.fecha_movimiento
    FROM movimientos_inventario m
    INNER JOIN productos p ON m.id_producto = p.id_producto
    INNER JOIN usuarios u ON m.id_usuario = u.id_usuario
    WHERE m.id_movimiento = ?
      AND p.id_barberia = ?
    LIMIT 1`,
    [idMovimiento, idBarberia]
  );

  return filas[0] || null;
}

// Lista el historial de movimientos de una barbería con filtros por producto, fecha y tipo
async function listarMovimientosPorBarberia(
  idBarberia,
  {
    idProducto = null,
    tipoMovimiento = null,
    fechaDesde = null,
    fechaHasta = null,
  } = {},
  connection = pool
) {
  const condiciones = ['p.id_barberia = ?'];
  const parametros = [idBarberia];

  if (idProducto !== null) {
    condiciones.push('m.id_producto = ?');
    parametros.push(idProducto);
  }

  if (tipoMovimiento) {
    condiciones.push('m.tipo_movimiento = ?');
    parametros.push(tipoMovimiento);
  }

  if (fechaDesde) {
    condiciones.push('m.fecha_movimiento >= ?');
    parametros.push(`${fechaDesde} 00:00:00`);
  }

  if (fechaHasta) {
    condiciones.push('m.fecha_movimiento <= ?');
    parametros.push(`${fechaHasta} 23:59:59`);
  }

  const [filas] = await connection.query(
    `SELECT
      m.id_movimiento,
      m.id_producto,
      p.nombre AS producto_nombre,
      p.unidad_medida,
      p.tipo_producto,
      p.stock_actual,
      p.stock_minimo,
      m.id_usuario,
      CONCAT(u.nombres, ' ', u.apellidos) AS usuario_nombre,
      m.id_detalle_venta,
      m.tipo_movimiento,
      m.cantidad,
      m.stock_anterior,
      m.stock_resultante,
      m.motivo,
      m.fecha_movimiento
    FROM movimientos_inventario m
    INNER JOIN productos p ON m.id_producto = p.id_producto
    INNER JOIN usuarios u ON m.id_usuario = u.id_usuario
    WHERE ${condiciones.join(' AND ')}
    ORDER BY m.fecha_movimiento DESC, m.id_movimiento DESC`,
    parametros
  );

  return filas;
}

module.exports = {
  crearMovimiento,
  buscarMovimientoPorIdYBarberia,
  listarMovimientosPorBarberia,
};
