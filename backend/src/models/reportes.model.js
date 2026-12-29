const pool = require('../config/db');

function construirFiltroFecha(columna, fechaDesde, fechaHasta) {
  const condiciones = [];
  const parametros = [];

  if (fechaDesde) {
    condiciones.push(`${columna} >= ?`);
    parametros.push(`${fechaDesde} 00:00:00`);
  }
  if (fechaHasta) {
    condiciones.push(`${columna} <= ?`);
    parametros.push(`${fechaHasta} 23:59:59`);
  }

  return {
    sql: condiciones.length > 0 ? `AND ${condiciones.join(' AND ')}` : '',
    parametros,
  };
}

// Total de ingresos y cantidad de ventas efectivas (excluye anuladas)
async function obtenerResumenVentas(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, idUsuarioRegistrador = null, metodoPago = null } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  if (idUsuarioRegistrador !== null && idEmpleado !== null) {
    extras.push(
      '(v.registrado_por = ? OR EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?))'
    );
    paramsExtras.push(idUsuarioRegistrador, idEmpleado);
  } else if (idEmpleado !== null) {
    extras.push(
      'EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?)'
    );
    paramsExtras.push(idEmpleado);
  }

  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      COALESCE(SUM(CASE WHEN v.estado = 'registrada' THEN v.total ELSE 0 END), 0) AS total_ingresos,
      COALESCE(SUM(CASE WHEN v.estado = 'registrada' THEN 1 ELSE 0 END), 0) AS cantidad_ventas,
      COALESCE(SUM(CASE WHEN v.estado = 'anulada' THEN 1 ELSE 0 END), 0) AS ventas_anuladas
    FROM ventas v
    WHERE v.id_barberia = ?
      ${filtro.sql}
      ${sqlExtras}`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas[0];
}

// Ventas agrupadas por método de pago (solo registradas para ingresos efectivos)
async function obtenerVentasPorMetodoPago(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, idUsuarioRegistrador = null } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  let sqlEmp = '';
  const paramsEmp = [];

  if (idUsuarioRegistrador !== null && idEmpleado !== null) {
    sqlEmp =
      'AND (v.registrado_por = ? OR EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?))';
    paramsEmp.push(idUsuarioRegistrador, idEmpleado);
  } else if (idEmpleado !== null) {
    sqlEmp =
      'AND EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?)';
    paramsEmp.push(idEmpleado);
  }

  const [filas] = await pool.query(
    `SELECT
      v.metodo_pago,
      COUNT(*) AS cantidad_ventas,
      COALESCE(SUM(v.total), 0) AS ingresos
    FROM ventas v
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      ${filtro.sql}
      ${sqlEmp}
    GROUP BY v.metodo_pago
    ORDER BY ingresos DESC, v.metodo_pago ASC`,
    [idBarberia, ...filtro.parametros, ...paramsEmp]
  );

  return filas;
}

// Ventas y servicios efectivos agrupados por empleado (excluye ventas anuladas)
async function obtenerVentasPorEmpleado(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, metodoPago = null } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('dv.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      e.id_empleado,
      CONCAT(u.nombres, ' ', u.apellidos) AS nombre,
      COUNT(DISTINCT v.id_venta) AS cantidad_ventas,
      COALESCE(SUM(dv.subtotal), 0) AS ingresos_generados,
      COALESCE(SUM(CASE WHEN dv.tipo_detalle = 'servicio' THEN dv.cantidad ELSE 0 END), 0) AS servicios_realizados
    FROM detalle_venta dv
    INNER JOIN ventas v ON dv.id_venta = v.id_venta
    INNER JOIN empleados e ON dv.id_empleado = e.id_empleado
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY e.id_empleado, u.nombres, u.apellidos
    ORDER BY ingresos_generados DESC, nombre ASC`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas;
}

// Servicios más vendidos (solo ventas registradas)
async function obtenerServiciosMasVendidos(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, metodoPago = null, limite = 5 } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('dv.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      dv.id_servicio,
      s.nombre,
      COALESCE(SUM(dv.cantidad), 0) AS cantidad_vendida,
      COALESCE(SUM(dv.subtotal), 0) AS ingresos_generados
    FROM detalle_venta dv
    INNER JOIN ventas v ON dv.id_venta = v.id_venta
    INNER JOIN servicios s ON dv.id_servicio = s.id_servicio
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      AND dv.tipo_detalle = 'servicio'
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY dv.id_servicio, s.nombre
    ORDER BY cantidad_vendida DESC, ingresos_generados DESC, s.nombre ASC
    LIMIT ?`,
    [idBarberia, ...filtro.parametros, ...paramsExtras, limite]
  );

  return filas;
}

// Cantidad de citas agrupadas por estado en la barbería
async function obtenerCitasPorEstado(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, idServicio = null, estado = null } = {}
) {
  const filtro = construirFiltroFecha('c.fecha_hora_inicio', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('c.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (estado) {
    extras.push('c.estado = ?');
    paramsExtras.push(estado);
  }
  if (idServicio !== null) {
    extras.push(
      'EXISTS (SELECT 1 FROM detalle_cita dc WHERE dc.id_cita = c.id_cita AND dc.id_servicio = ?)'
    );
    paramsExtras.push(idServicio);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      c.estado,
      COUNT(*) AS total
    FROM citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    WHERE cb.id_barberia = ?
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY c.estado`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas;
}

// Citas agrupadas por empleado
async function obtenerCitasPorEmpleado(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, idServicio = null, estado = null } = {}
) {
  const filtro = construirFiltroFecha('c.fecha_hora_inicio', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('c.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (estado) {
    extras.push('c.estado = ?');
    paramsExtras.push(estado);
  }
  if (idServicio !== null) {
    extras.push(
      'EXISTS (SELECT 1 FROM detalle_cita dc WHERE dc.id_cita = c.id_cita AND dc.id_servicio = ?)'
    );
    paramsExtras.push(idServicio);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      e.id_empleado,
      CONCAT(u.nombres, ' ', u.apellidos) AS nombre,
      COUNT(*) AS total_citas,
      COALESCE(SUM(CASE WHEN c.estado = 'completada' THEN 1 ELSE 0 END), 0) AS completadas,
      COALESCE(SUM(CASE WHEN c.estado = 'cancelada' THEN 1 ELSE 0 END), 0) AS canceladas,
      COALESCE(SUM(CASE WHEN c.estado = 'no_asistio' THEN 1 ELSE 0 END), 0) AS inasistencias
    FROM citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    INNER JOIN empleados e ON c.id_empleado = e.id_empleado
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    WHERE cb.id_barberia = ?
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY e.id_empleado, u.nombres, u.apellidos
    ORDER BY total_citas DESC, nombre ASC`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas;
}

// Cantidad de clientes vinculados activamente a la barbería
async function obtenerClientesActivos(idBarberia) {
  const [filas] = await pool.query(
    `SELECT COUNT(*) AS total
    FROM cliente_barberia
    WHERE id_barberia = ?
      AND estado = 'activa'`,
    [idBarberia]
  );

  return Number(filas[0].total);
}

// Servicios más solicitados dentro del rango de fechas
async function obtenerServiciosMasSolicitados(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, idServicio = null, estado = null, limite = 5 } = {}
) {
  const filtro = construirFiltroFecha('c.fecha_hora_inicio', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('c.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (estado) {
    extras.push('c.estado = ?');
    paramsExtras.push(estado);
  }
  if (idServicio !== null) {
    extras.push('dc.id_servicio = ?');
    paramsExtras.push(idServicio);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      dc.id_servicio,
      s.nombre,
      COUNT(*) AS cantidad_solicitudes
    FROM detalle_cita dc
    INNER JOIN citas c ON dc.id_cita = c.id_cita
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    INNER JOIN servicios s ON dc.id_servicio = s.id_servicio
    WHERE cb.id_barberia = ?
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY dc.id_servicio, s.nombre
    ORDER BY cantidad_solicitudes DESC, s.nombre ASC
    LIMIT ?`,
    [idBarberia, ...filtro.parametros, ...paramsExtras, limite]
  );

  return filas;
}

// Productos más vendidos excluyendo ventas anuladas
async function obtenerProductosMasVendidos(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, metodoPago = null, limite = 5 } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idEmpleado !== null) {
    extras.push('dv.id_empleado = ?');
    paramsExtras.push(idEmpleado);
  }
  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      dv.id_producto,
      p.nombre,
      p.unidad_medida,
      COALESCE(SUM(dv.cantidad), 0) AS cantidad_vendida,
      COALESCE(SUM(dv.subtotal), 0) AS ingresos_generados
    FROM detalle_venta dv
    INNER JOIN ventas v ON dv.id_venta = v.id_venta
    INNER JOIN productos p ON dv.id_producto = p.id_producto
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      AND dv.tipo_detalle = 'producto'
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY dv.id_producto, p.nombre, p.unidad_medida
    ORDER BY cantidad_vendida DESC, ingresos_generados DESC, p.nombre ASC
    LIMIT ?`,
    [idBarberia, ...filtro.parametros, ...paramsExtras, limite]
  );

  return filas;
}

// Productos activos con existencias iguales o inferiores al stock mínimo
async function obtenerProductosStockBajo(idBarberia) {
  const [filas] = await pool.query(
    `SELECT
      id_producto,
      nombre,
      tipo_producto,
      unidad_medida,
      stock_actual,
      stock_minimo
    FROM productos
    WHERE id_barberia = ?
      AND estado = 1
      AND stock_actual <= stock_minimo
    ORDER BY (stock_actual - stock_minimo) ASC, nombre ASC`,
    [idBarberia]
  );

  return filas;
}

// Resumen de movimientos de inventario agrupados por tipo
async function obtenerResumenMovimientos(
  idBarberia,
  fechaDesde,
  fechaHasta,
  idProducto = null
) {
  const filtro = construirFiltroFecha('m.fecha_movimiento', fechaDesde, fechaHasta);
  const sqlProd = idProducto !== null ? 'AND m.id_producto = ?' : '';
  const paramsProd = idProducto !== null ? [idProducto] : [];

  const [filas] = await pool.query(
    `SELECT
      m.tipo_movimiento,
      COUNT(*) AS cantidad_movimientos,
      COALESCE(SUM(m.cantidad), 0) AS total_unidades
    FROM movimientos_inventario m
    INNER JOIN productos p ON m.id_producto = p.id_producto
    WHERE p.id_barberia = ?
      ${filtro.sql}
      ${sqlProd}
    GROUP BY m.tipo_movimiento`,
    [idBarberia, ...filtro.parametros, ...paramsProd]
  );

  return filas;
}

// Ingresos agrupados por día (solo ventas registradas)
async function obtenerIngresosPorDia(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, metodoPago = null } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  if (idEmpleado !== null) {
    extras.push(
      'EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?)'
    );
    paramsExtras.push(idEmpleado);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      DATE_FORMAT(v.fecha_venta, '%Y-%m-%d') AS fecha,
      COUNT(*) AS cantidad_ventas,
      COALESCE(SUM(v.total), 0) AS ingresos
    FROM ventas v
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY DATE_FORMAT(v.fecha_venta, '%Y-%m-%d')
    ORDER BY fecha ASC`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas;
}

// Ingresos agrupados por mes (solo ventas registradas)
async function obtenerIngresosPorMes(
  idBarberia,
  fechaDesde,
  fechaHasta,
  { idEmpleado = null, metodoPago = null } = {}
) {
  const filtro = construirFiltroFecha('v.fecha_venta', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (metodoPago) {
    extras.push('v.metodo_pago = ?');
    paramsExtras.push(metodoPago);
  }
  if (idEmpleado !== null) {
    extras.push(
      'EXISTS (SELECT 1 FROM detalle_venta dvf WHERE dvf.id_venta = v.id_venta AND dvf.id_empleado = ?)'
    );
    paramsExtras.push(idEmpleado);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      DATE_FORMAT(v.fecha_venta, '%Y-%m') AS mes,
      COUNT(*) AS cantidad_ventas,
      COALESCE(SUM(v.total), 0) AS ingresos
    FROM ventas v
    WHERE v.id_barberia = ?
      AND v.estado = 'registrada'
      ${filtro.sql}
      ${sqlExtras}
    GROUP BY DATE_FORMAT(v.fecha_venta, '%Y-%m')
    ORDER BY mes ASC`,
    [idBarberia, ...filtro.parametros, ...paramsExtras]
  );

  return filas;
}

// --- Consultas globales exclusivas del Superadministrador (nunca mezclan ventas internas) ---

async function obtenerResumenBarberiasGlobal() {
  const [filas] = await pool.query(
    `SELECT
      COUNT(*) AS total,
      COALESCE(SUM(CASE WHEN estado = 1 THEN 1 ELSE 0 END), 0) AS activas,
      COALESCE(SUM(CASE WHEN estado = 0 THEN 1 ELSE 0 END), 0) AS inactivas
    FROM barberias`
  );
  return filas[0];
}

async function obtenerResumenSuscripcionesGlobal() {
  const [filas] = await pool.query(
    `SELECT
      COALESCE(SUM(CASE WHEN estado = 'activa' AND fecha_vencimiento > NOW() THEN 1 ELSE 0 END), 0) AS vigentes,
      COALESCE(SUM(CASE WHEN estado = 'vencida' OR (estado = 'activa' AND fecha_vencimiento <= NOW()) THEN 1 ELSE 0 END), 0) AS vencidas,
      COALESCE(SUM(CASE WHEN estado = 'activa' AND fecha_vencimiento > NOW() AND fecha_vencimiento <= DATE_ADD(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END), 0) AS proximas_a_vencer
    FROM suscripciones`
  );
  return filas[0];
}

async function obtenerSuscripcionesProximasAVencer() {
  const [filas] = await pool.query(
    `SELECT
      s.id_suscripcion,
      s.id_barberia,
      b.nombre AS barberia_nombre,
      s.fecha_inicio,
      s.fecha_vencimiento,
      DATEDIFF(s.fecha_vencimiento, NOW()) AS dias_restantes,
      s.valor,
      s.estado
    FROM suscripciones s
    INNER JOIN barberias b ON s.id_barberia = b.id_barberia
    WHERE s.estado = 'activa'
      AND s.fecha_vencimiento > NOW()
      AND s.fecha_vencimiento <= DATE_ADD(NOW(), INTERVAL 7 DAY)
    ORDER BY s.fecha_vencimiento ASC, s.id_suscripcion ASC`
  );
  return filas;
}

async function obtenerUsuariosPorRolGlobal() {
  const [filas] = await pool.query(
    `SELECT
      r.id_rol,
      r.nombre AS rol,
      COUNT(u.id_usuario) AS total
    FROM roles r
    LEFT JOIN usuarios u ON r.id_rol = u.id_rol
    GROUP BY r.id_rol, r.nombre
    ORDER BY r.id_rol ASC`
  );
  return filas;
}

async function obtenerIngresosSuscripcionesGlobal(fechaDesde, fechaHasta) {
  const filtro = construirFiltroFecha('fecha_pago', fechaDesde, fechaHasta);
  const [filas] = await pool.query(
    `SELECT
      COALESCE(SUM(valor), 0) AS total_ingresos,
      COUNT(*) AS total_pagos
    FROM suscripciones
    WHERE fecha_pago IS NOT NULL
      AND estado IN ('activa', 'vencida')
      ${filtro.sql}`,
    filtro.parametros
  );
  return filas[0];
}

async function obtenerNuevasBarberiasPorMes(fechaDesde, fechaHasta) {
  const filtro = construirFiltroFecha('fecha_registro', fechaDesde, fechaHasta);
  const [filas] = await pool.query(
    `SELECT
      DATE_FORMAT(fecha_registro, '%Y-%m') AS mes,
      COUNT(*) AS cantidad
    FROM barberias
    WHERE 1 = 1
      ${filtro.sql}
    GROUP BY DATE_FORMAT(fecha_registro, '%Y-%m')
    ORDER BY mes ASC`,
    filtro.parametros
  );
  return filas;
}

async function obtenerIngresosMensualesSuscripciones(fechaDesde, fechaHasta) {
  const filtro = construirFiltroFecha('fecha_pago', fechaDesde, fechaHasta);
  const [filas] = await pool.query(
    `SELECT
      DATE_FORMAT(fecha_pago, '%Y-%m') AS mes,
      COUNT(*) AS cantidad_pagos,
      COALESCE(SUM(valor), 0) AS ingresos
    FROM suscripciones
    WHERE fecha_pago IS NOT NULL
      AND estado IN ('activa', 'vencida')
      ${filtro.sql}
    GROUP BY DATE_FORMAT(fecha_pago, '%Y-%m')
    ORDER BY mes ASC`,
    filtro.parametros
  );
  return filas;
}

async function obtenerHistorialPagosSuscripciones({
  fechaDesde = null,
  fechaHasta = null,
  idBarberia = null,
  estado = null,
} = {}) {
  const filtro = construirFiltroFecha('s.fecha_pago', fechaDesde, fechaHasta);
  const extras = [];
  const paramsExtras = [];

  if (idBarberia !== null) {
    extras.push('s.id_barberia = ?');
    paramsExtras.push(idBarberia);
  }
  if (estado) {
    extras.push('s.estado = ?');
    paramsExtras.push(estado);
  }
  const sqlExtras = extras.length > 0 ? `AND ${extras.join(' AND ')}` : '';

  const [filas] = await pool.query(
    `SELECT
      s.id_suscripcion,
      s.id_barberia,
      b.nombre AS barberia_nombre,
      s.registrado_por,
      CONCAT(u.nombres, ' ', u.apellidos) AS registrado_por_nombre,
      s.fecha_inicio,
      s.fecha_vencimiento,
      s.valor,
      s.fecha_pago,
      s.referencia_pago,
      s.estado
    FROM suscripciones s
    INNER JOIN barberias b ON s.id_barberia = b.id_barberia
    INNER JOIN usuarios u ON s.registrado_por = u.id_usuario
    WHERE 1 = 1
      ${filtro.sql}
      ${sqlExtras}
    ORDER BY COALESCE(s.fecha_pago, s.fecha_inicio) DESC, s.id_suscripcion DESC`,
    [...filtro.parametros, ...paramsExtras]
  );
  return filas;
}

module.exports = {
  obtenerResumenVentas,
  obtenerVentasPorMetodoPago,
  obtenerVentasPorEmpleado,
  obtenerServiciosMasVendidos,
  obtenerCitasPorEstado,
  obtenerCitasPorEmpleado,
  obtenerClientesActivos,
  obtenerServiciosMasSolicitados,
  obtenerProductosMasVendidos,
  obtenerProductosStockBajo,
  obtenerResumenMovimientos,
  obtenerIngresosPorDia,
  obtenerIngresosPorMes,
  obtenerResumenBarberiasGlobal,
  obtenerResumenSuscripcionesGlobal,
  obtenerSuscripcionesProximasAVencer,
  obtenerUsuariosPorRolGlobal,
  obtenerIngresosSuscripcionesGlobal,
  obtenerNuevasBarberiasPorMes,
  obtenerIngresosMensualesSuscripciones,
  obtenerHistorialPagosSuscripciones,
};
