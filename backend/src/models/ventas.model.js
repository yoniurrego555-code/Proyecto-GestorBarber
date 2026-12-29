const pool = require('../config/db');

// Verifica si ya existe una venta registrada (no anulada) asociada a una cita
async function buscarVentaRegistradaPorCita(idCita, connection) {
  const [filas] = await connection.query(
    `SELECT id_venta, numero_comprobante
    FROM ventas
    WHERE id_cita = ?
      AND estado = 'registrada'
    LIMIT 1
    FOR UPDATE`,
    [idCita]
  );

  return filas[0] || null;
}

// Lee el snapshot original de servicios pactados en detalle_cita (conserva precio y duración de la cita)
async function listarDetallesCita(idCita, connection) {
  const [filas] = await connection.query(
    `SELECT
      dc.id_detalle_cita,
      dc.id_servicio,
      s.nombre AS servicio_nombre,
      dc.precio_pactado,
      dc.duracion_pactada
    FROM detalle_cita dc
    INNER JOIN servicios s ON dc.id_servicio = s.id_servicio
    WHERE dc.id_cita = ?
    ORDER BY dc.id_detalle_cita ASC`,
    [idCita]
  );

  return filas;
}

// Inserta la cabecera de la venta en estado 'registrada'
async function crearVenta(
  {
    id_barberia,
    id_cliente_barberia,
    id_cita,
    registrado_por,
    numero_comprobante,
    tipo_venta,
    metodo_pago,
    total,
  },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO ventas (
      id_barberia,
      id_cliente_barberia,
      id_cita,
      registrado_por,
      numero_comprobante,
      tipo_venta,
      metodo_pago,
      total,
      estado,
      fecha_venta
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'registrada', NOW())`,
    [
      id_barberia,
      id_cliente_barberia,
      id_cita,
      registrado_por,
      numero_comprobante,
      tipo_venta,
      metodo_pago,
      total,
    ]
  );

  return resultado.insertId;
}

// Inserta un ítem (servicio o producto) en detalle_venta
async function crearDetalleVenta(
  {
    id_venta,
    id_servicio,
    id_producto,
    id_empleado,
    tipo_detalle,
    descripcion,
    cantidad,
    precio_unitario,
    duracion_servicio,
    subtotal,
  },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO detalle_venta (
      id_venta,
      id_servicio,
      id_producto,
      id_empleado,
      tipo_detalle,
      descripcion,
      cantidad,
      precio_unitario,
      duracion_servicio,
      subtotal
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id_venta,
      id_servicio,
      id_producto,
      id_empleado,
      tipo_detalle,
      descripcion,
      cantidad,
      precio_unitario,
      duracion_servicio,
      subtotal,
    ]
  );

  return resultado.insertId;
}

// Consulta una venta completa con sus detalles dentro de la barbería indicada
async function buscarVentaPorIdYBarberia(
  idVenta,
  idBarberia,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [ventas] = await connection.query(
    `SELECT
      v.id_venta,
      v.id_barberia,
      b.nombre AS barberia_nombre,
      v.id_cliente_barberia,
      cl.id_cliente,
      CONCAT(u_cli.nombres, ' ', u_cli.apellidos) AS cliente_nombre,
      v.id_cita,
      v.registrado_por,
      CONCAT(u_reg.nombres, ' ', u_reg.apellidos) AS registrado_por_nombre,
      v.numero_comprobante,
      v.tipo_venta,
      v.metodo_pago,
      v.total,
      v.estado,
      v.fecha_venta,
      v.anulado_por,
      CONCAT(u_anu.nombres, ' ', u_anu.apellidos) AS anulado_por_nombre,
      v.motivo_anulacion,
      v.fecha_anulacion
    FROM ventas v
    INNER JOIN barberias b ON v.id_barberia = b.id_barberia
    INNER JOIN usuarios u_reg ON v.registrado_por = u_reg.id_usuario
    LEFT JOIN usuarios u_anu ON v.anulado_por = u_anu.id_usuario
    LEFT JOIN cliente_barberia cb ON v.id_cliente_barberia = cb.id_cliente_barberia
    LEFT JOIN clientes cl ON cb.id_cliente = cl.id_cliente
    LEFT JOIN usuarios u_cli ON cl.id_usuario = u_cli.id_usuario
    WHERE v.id_venta = ?
      AND v.id_barberia = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idVenta, idBarberia]
  );

  if (ventas.length === 0) {
    return null;
  }

  const [detalles] = await connection.query(
    `SELECT
      dv.id_detalle_venta,
      dv.tipo_detalle,
      dv.id_servicio,
      dv.id_producto,
      dv.id_empleado,
      CONCAT(u_emp.nombres, ' ', u_emp.apellidos) AS empleado_nombre,
      dv.descripcion,
      dv.cantidad,
      dv.precio_unitario,
      dv.duracion_servicio,
      dv.subtotal
    FROM detalle_venta dv
    LEFT JOIN empleados e ON dv.id_empleado = e.id_empleado
    LEFT JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    LEFT JOIN usuarios u_emp ON ub.id_usuario = u_emp.id_usuario
    WHERE dv.id_venta = ?
    ORDER BY dv.id_detalle_venta ASC`,
    [idVenta]
  );

  return { venta: ventas[0], detalles };
}

// Lista ventas con sus detalles (en lote, sin N+1) y filtros por fecha, empleado, método de pago y estado
async function listarVentasPorBarberia(
  idBarberia,
  {
    fechaDesde = null,
    fechaHasta = null,
    idEmpleado = null,
    idUsuarioRegistrador = null,
    metodoPago = null,
    estado = null,
  } = {},
  connection = pool
) {
  const condiciones = ['v.id_barberia = ?'];
  const parametros = [idBarberia];

  if (fechaDesde) {
    condiciones.push('v.fecha_venta >= ?');
    parametros.push(`${fechaDesde} 00:00:00`);
  }

  if (fechaHasta) {
    condiciones.push('v.fecha_venta <= ?');
    parametros.push(`${fechaHasta} 23:59:59`);
  }

  if (metodoPago) {
    condiciones.push('v.metodo_pago = ?');
    parametros.push(metodoPago);
  }

  if (estado) {
    condiciones.push('v.estado = ?');
    parametros.push(estado);
  }

  if (idUsuarioRegistrador !== null && idEmpleado !== null) {
    condiciones.push(
      '(v.registrado_por = ? OR EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?))'
    );
    parametros.push(idUsuarioRegistrador, idEmpleado);
  } else if (idEmpleado !== null) {
    condiciones.push(
      'EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?)'
    );
    parametros.push(idEmpleado);
  }

  const [ventas] = await connection.query(
    `SELECT
      v.id_venta,
      v.id_barberia,
      v.id_cliente_barberia,
      cl.id_cliente,
      CONCAT(u_cli.nombres, ' ', u_cli.apellidos) AS cliente_nombre,
      v.id_cita,
      v.registrado_por,
      CONCAT(u_reg.nombres, ' ', u_reg.apellidos) AS registrado_por_nombre,
      v.numero_comprobante,
      v.tipo_venta,
      v.metodo_pago,
      v.total,
      v.estado,
      v.fecha_venta,
      v.anulado_por,
      CONCAT(u_anu.nombres, ' ', u_anu.apellidos) AS anulado_por_nombre,
      v.motivo_anulacion,
      v.fecha_anulacion
    FROM ventas v
    INNER JOIN usuarios u_reg ON v.registrado_por = u_reg.id_usuario
    LEFT JOIN usuarios u_anu ON v.anulado_por = u_anu.id_usuario
    LEFT JOIN cliente_barberia cb ON v.id_cliente_barberia = cb.id_cliente_barberia
    LEFT JOIN clientes cl ON cb.id_cliente = cl.id_cliente
    LEFT JOIN usuarios u_cli ON cl.id_usuario = u_cli.id_usuario
    WHERE ${condiciones.join(' AND ')}
    ORDER BY v.fecha_venta DESC, v.id_venta DESC`,
    parametros
  );

  if (ventas.length === 0) {
    return [];
  }

  const idsVentas = ventas.map((v) => v.id_venta);
  const [detalles] = await connection.query(
    `SELECT
      dv.id_detalle_venta,
      dv.id_venta,
      dv.tipo_detalle,
      dv.id_servicio,
      dv.id_producto,
      dv.id_empleado,
      CONCAT(u_emp.nombres, ' ', u_emp.apellidos) AS empleado_nombre,
      dv.descripcion,
      dv.cantidad,
      dv.precio_unitario,
      dv.duracion_servicio,
      dv.subtotal
    FROM detalle_venta dv
    LEFT JOIN empleados e ON dv.id_empleado = e.id_empleado
    LEFT JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    LEFT JOIN usuarios u_emp ON ub.id_usuario = u_emp.id_usuario
    WHERE dv.id_venta IN (?)
    ORDER BY dv.id_detalle_venta ASC`,
    [idsVentas]
  );

  const detallesPorVenta = new Map();
  for (const det of detalles) {
    if (!detallesPorVenta.has(det.id_venta)) {
      detallesPorVenta.set(det.id_venta, []);
    }
    detallesPorVenta.get(det.id_venta).push(det);
  }

  return ventas.map((venta) => ({
    venta,
    detalles: detallesPorVenta.get(venta.id_venta) || [],
  }));
}

// Marca una venta como anulada (conservando el historial y liberando cita_vigente)
async function anularVenta(
  { id_venta, id_barberia, anulado_por, motivo_anulacion },
  connection
) {
  await connection.query(
    `UPDATE ventas
    SET
      estado = 'anulada',
      anulado_por = ?,
      motivo_anulacion = ?,
      fecha_anulacion = NOW()
    WHERE id_venta = ?
      AND id_barberia = ?`,
    [anulado_por, motivo_anulacion, id_venta, id_barberia]
  );
}

module.exports = {
  buscarVentaRegistradaPorCita,
  listarDetallesCita,
  crearVenta,
  crearDetalleVenta,
  buscarVentaPorIdYBarberia,
  listarVentasPorBarberia,
  anularVenta,
};
