const pool = require('../config/db');

// Lista y busca productos pertenecientes únicamente a la barbería indicada
async function listarProductosPorBarberia(
  idBarberia,
  { buscar = null, tipo_producto = null, estado = null, soloStockBajo = false } = {},
  connection = pool
) {
  const condiciones = ['id_barberia = ?'];
  const parametros = [idBarberia];

  if (estado !== null) {
    condiciones.push('estado = ?');
    parametros.push(estado);
  }

  if (tipo_producto) {
    condiciones.push('tipo_producto = ?');
    parametros.push(tipo_producto);
  }

  if (buscar) {
    const patron = `%${buscar}%`;
    condiciones.push('(nombre LIKE ? OR descripcion LIKE ? OR unidad_medida LIKE ?)');
    parametros.push(patron, patron, patron);
  }

  if (soloStockBajo) {
    condiciones.push('stock_actual <= stock_minimo');
  }

  const [filas] = await connection.query(
    `SELECT
      id_producto,
      id_barberia,
      nombre,
      descripcion,
      imagen_url,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_actual,
      stock_minimo,
      estado,
      fecha_creacion
    FROM productos
    WHERE ${condiciones.join(' AND ')}
    ORDER BY estado DESC, (stock_actual <= stock_minimo) DESC, nombre ASC, id_producto ASC`,
    parametros
  );

  return filas;
}

// Consulta un producto verificando que pertenezca a la barbería indicada
async function buscarProductoPorIdYBarberia(
  idProducto,
  idBarberia,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      id_producto,
      id_barberia,
      nombre,
      descripcion,
      imagen_url,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_actual,
      stock_minimo,
      estado,
      fecha_creacion
    FROM productos
    WHERE id_producto = ?
      AND id_barberia = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idProducto, idBarberia]
  );

  return filas[0] || null;
}

// Verifica si ya existe un producto con el mismo nombre dentro de la misma barbería
async function buscarNombreDuplicado(
  idBarberia,
  nombre,
  excluirIdProducto = null,
  connection = pool
) {
  const parametros = [idBarberia, nombre];
  let clausulaExclusion = '';

  if (excluirIdProducto !== null) {
    clausulaExclusion = 'AND id_producto <> ?';
    parametros.push(excluirIdProducto);
  }

  const [filas] = await connection.query(
    `SELECT id_producto
    FROM productos
    WHERE id_barberia = ?
      AND LOWER(TRIM(nombre)) = LOWER(?)
      ${clausulaExclusion}
    LIMIT 1
    FOR UPDATE`,
    parametros
  );

  return filas[0] || null;
}

// Registra un nuevo producto en la tabla productos (DER V5)
async function crearProducto(
  {
    id_barberia,
    nombre,
    descripcion,
    imagen_url,
    tipo_producto,
    unidad_medida,
    precio_compra,
    precio_venta,
    stock_actual,
    stock_minimo,
    estado,
  },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO productos (
      id_barberia,
      nombre,
      descripcion,
      imagen_url,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_actual,
      stock_minimo,
      estado,
      fecha_creacion
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      id_barberia,
      nombre,
      descripcion,
      imagen_url,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_actual,
      stock_minimo,
      estado,
    ]
  );

  return resultado.insertId;
}

// Actualiza los datos editables del producto (stock_actual se conserva; se gestiona vía movimientos)
async function actualizarProducto(
  idProducto,
  idBarberia,
  {
    nombre,
    descripcion,
    imagen_url,
    tipo_producto,
    unidad_medida,
    precio_compra,
    precio_venta,
    stock_minimo,
    estado,
  },
  connection
) {
  await connection.query(
    `UPDATE productos
    SET
      nombre = ?,
      descripcion = ?,
      imagen_url = ?,
      tipo_producto = ?,
      unidad_medida = ?,
      precio_compra = ?,
      precio_venta = ?,
      stock_minimo = ?,
      estado = ?
    WHERE id_producto = ?
      AND id_barberia = ?`,
    [
      nombre,
      descripcion,
      imagen_url,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_minimo,
      estado,
      idProducto,
      idBarberia,
    ]
  );
}

// Cambia únicamente el estado lógico (1 = activo, 0 = inactivo) para conservar el historial
async function actualizarEstadoProducto(
  idProducto,
  idBarberia,
  estado,
  connection
) {
  await connection.query(
    `UPDATE productos
    SET estado = ?
    WHERE id_producto = ?
      AND id_barberia = ?`,
    [estado, idProducto, idBarberia]
  );
}

// Consulta productos por lista de IDs dentro de una barbería (reutilizable al registrar ventas en M7)
async function buscarProductosPorIdsYBarberia(
  idBarberia,
  idsProductos,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT
      id_producto,
      id_barberia,
      nombre,
      tipo_producto,
      unidad_medida,
      precio_compra,
      precio_venta,
      stock_actual,
      stock_minimo,
      estado
    FROM productos
    WHERE id_barberia = ?
      AND id_producto IN (?)`,
    [idBarberia, idsProductos]
  );

  return filas;
}

// Actualiza stock_actual únicamente desde una transacción que registre su movimiento en movimientos_inventario
async function actualizarStockProducto(
  idProducto,
  idBarberia,
  stockResultante,
  connection
) {
  await connection.query(
    `UPDATE productos
    SET stock_actual = ?
    WHERE id_producto = ?
      AND id_barberia = ?`,
    [stockResultante, idProducto, idBarberia]
  );
}

module.exports = {
  listarProductosPorBarberia,
  buscarProductoPorIdYBarberia,
  buscarNombreDuplicado,
  crearProducto,
  actualizarProducto,
  actualizarEstadoProducto,
  actualizarStockProducto,
  buscarProductosPorIdsYBarberia,
};
