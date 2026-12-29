const empleadosModel = require('../models/empleados.model');
const productosModel = require('../models/productos.model');
const reportesModel = require('../models/reportes.model');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');
const {
  ESTADOS_CITA_VALIDOS,
  validarFiltrosHistorial,
} = require('./historial.service');
const { obtenerAhoraBogota } = require('./citas.service');

const ZONA_HORARIA = 'America/Bogota';
const METODOS_PAGO = new Set(['efectivo', 'transferencia', 'tarjeta']);
const TIPOS_MOVIMIENTO = [
  'entrada',
  'salida',
  'consumo',
  'ajuste',
  'venta',
  'devolucion',
];

function validarIdQuery(valor, nombre) {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }
  if (typeof valor !== 'string' || !/^\d+$/.test(valor.trim())) {
    throw crearError(`El filtro ${nombre} no es válido`, 400);
  }
  const id = Number(valor.trim());
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError(`El filtro ${nombre} no es válido`, 400);
  }
  return id;
}

// Resuelve barbería y alcance por rol (permite consulta aunque la suscripción esté vencida)
async function resolverAlcanceReporte(usuario, query = {}) {
  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    const idEmpleado = validarIdQuery(query.id_empleado, 'id_empleado');
    return {
      barberia: {
        id_barberia: barberia.id_barberia,
        nombre: barberia.nombre,
      },
      idEmpleado,
      idUsuarioRegistrador: null,
    };
  }

  if (usuario.rol === 'Empleado') {
    const emp = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!emp) {
      throw crearError(
        'No se encontró un perfil de empleado activo para consultar reportes',
        403
      );
    }
    if (query.id_empleado !== undefined && query.id_empleado !== '') {
      throw crearError(
        'El barbero únicamente puede consultar información de su propia actividad',
        403
      );
    }
    return {
      barberia: {
        id_barberia: emp.id_barberia,
        nombre: emp.barberia_nombre,
      },
      idEmpleado: emp.id_empleado,
      idUsuarioRegistrador: usuario.id_usuario,
    };
  }

  throw crearError('No tiene permisos para consultar reportes', 403);
}

// GET /api/reportes/dashboard — Solo Administrador
async function obtenerDashboard(idUsuarioAdmin, query = {}) {
  const barberia = await obtenerBarberiaDeAdmin(idUsuarioAdmin);
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });

  const [
    resumenVentas,
    citasPorEstadoFilas,
    clientesActivos,
    serviciosMasSolicitados,
    productosMasVendidos,
    productosStockBajo,
    ingresosPorDia,
    ingresosPorMes,
  ] = await Promise.all([
    reportesModel.obtenerResumenVentas(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
    reportesModel.obtenerCitasPorEstado(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
    reportesModel.obtenerClientesActivos(barberia.id_barberia),
    reportesModel.obtenerServiciosMasSolicitados(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
    reportesModel.obtenerProductosMasVendidos(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
    reportesModel.obtenerProductosStockBajo(barberia.id_barberia),
    reportesModel.obtenerIngresosPorDia(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
    reportesModel.obtenerIngresosPorMes(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta
    ),
  ]);

  const citas_por_estado = {};
  for (const estado of ESTADOS_CITA_VALIDOS) {
    citas_por_estado[estado] = 0;
  }
  for (const fila of citasPorEstadoFilas) {
    citas_por_estado[fila.estado] = Number(fila.total);
  }

  return {
    zona_horaria: ZONA_HORARIA,
    fecha_consulta: obtenerAhoraBogota().fecha,
    barberia: {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
    },
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
    },
    resumen: {
      total_ingresos: Number(resumenVentas.total_ingresos),
      cantidad_ventas: Number(resumenVentas.cantidad_ventas),
      ventas_anuladas: Number(resumenVentas.ventas_anuladas),
      clientes_activos: clientesActivos,
      total_productos_stock_bajo: productosStockBajo.length,
    },
    citas_por_estado,
    servicios_mas_solicitados: serviciosMasSolicitados.map((s) => ({
      id_servicio: s.id_servicio,
      nombre: s.nombre,
      cantidad_solicitudes: Number(s.cantidad_solicitudes),
    })),
    productos_mas_vendidos: productosMasVendidos.map((p) => ({
      id_producto: p.id_producto,
      nombre: p.nombre,
      unidad_medida: p.unidad_medida,
      cantidad_vendida: Number(p.cantidad_vendida),
      ingresos_generados: Number(p.ingresos_generados),
    })),
    productos_stock_bajo: productosStockBajo.map((p) => ({
      id_producto: p.id_producto,
      nombre: p.nombre,
      tipo_producto: p.tipo_producto,
      unidad_medida: p.unidad_medida,
      stock_actual: Number(p.stock_actual),
      stock_minimo: Number(p.stock_minimo),
    })),
    graficas: {
      ingresos_por_dia: ingresosPorDia.map((d) => ({
        fecha: d.fecha,
        cantidad_ventas: Number(d.cantidad_ventas),
        ingresos: Number(d.ingresos),
      })),
      ingresos_por_mes: ingresosPorMes.map((m) => ({
        mes: m.mes,
        cantidad_ventas: Number(m.cantidad_ventas),
        ingresos: Number(m.ingresos),
      })),
    },
  };
}

// GET /api/reportes/ventas — Administrador y Barbero (propia actividad)
async function obtenerReporteVentas(usuario, query = {}) {
  const alcance = await resolverAlcanceReporte(usuario, query);
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });

  let metodoPago = null;
  if (
    query.metodo_pago !== undefined &&
    query.metodo_pago !== null &&
    query.metodo_pago !== ''
  ) {
    if (
      typeof query.metodo_pago !== 'string' ||
      !METODOS_PAGO.has(query.metodo_pago.trim().toLowerCase())
    ) {
      throw crearError(
        'El filtro metodo_pago debe ser efectivo, transferencia o tarjeta',
        400
      );
    }
    metodoPago = query.metodo_pago.trim().toLowerCase();
  }

  const opts = {
    idEmpleado: alcance.idEmpleado,
    idUsuarioRegistrador: alcance.idUsuarioRegistrador,
    metodoPago,
  };

  const [
    resumenVentas,
    porMetodo,
    porEmpleado,
    serviciosMasVendidos,
    productosMasVendidos,
    ingresosPorDia,
    ingresosPorMes,
  ] = await Promise.all([
    reportesModel.obtenerResumenVentas(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerVentasPorMetodoPago(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerVentasPorEmpleado(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerServiciosMasVendidos(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerProductosMasVendidos(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerIngresosPorDia(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerIngresosPorMes(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
  ]);

  return {
    zona_horaria: ZONA_HORARIA,
    barberia: alcance.barberia,
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
      id_empleado: alcance.idEmpleado,
      metodo_pago: metodoPago,
    },
    resumen: {
      total_ingresos: Number(resumenVentas.total_ingresos),
      ventas_registradas: Number(resumenVentas.cantidad_ventas),
      ventas_anuladas: Number(resumenVentas.ventas_anuladas),
    },
    ventas_por_metodo_pago: porMetodo.map((m) => ({
      metodo_pago: m.metodo_pago,
      cantidad_ventas: Number(m.cantidad_ventas),
      ingresos: Number(m.ingresos),
    })),
    ventas_por_empleado: porEmpleado.map((e) => ({
      id_empleado: e.id_empleado,
      nombre: e.nombre,
      cantidad_ventas: Number(e.cantidad_ventas),
      ingresos_generados: Number(e.ingresos_generados),
    })),
    servicios_mas_vendidos: serviciosMasVendidos.map((s) => ({
      id_servicio: s.id_servicio,
      nombre: s.nombre,
      cantidad_vendida: Number(s.cantidad_vendida),
      ingresos_generados: Number(s.ingresos_generados),
    })),
    productos_mas_vendidos: productosMasVendidos.map((p) => ({
      id_producto: p.id_producto,
      nombre: p.nombre,
      unidad_medida: p.unidad_medida,
      cantidad_vendida: Number(p.cantidad_vendida),
      ingresos_generados: Number(p.ingresos_generados),
    })),
    ingresos_por_dia: ingresosPorDia.map((d) => ({
      fecha: d.fecha,
      cantidad_ventas: Number(d.cantidad_ventas),
      ingresos: Number(d.ingresos),
    })),
    ingresos_por_mes: ingresosPorMes.map((m) => ({
      mes: m.mes,
      cantidad_ventas: Number(m.cantidad_ventas),
      ingresos: Number(m.ingresos),
    })),
  };
}

// GET /api/reportes/citas — Administrador y Barbero (propia actividad)
async function obtenerReporteCitas(usuario, query = {}) {
  const alcance = await resolverAlcanceReporte(usuario, query);
  const { fechaDesde, fechaHasta, estado } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
    estado: query.estado,
  });
  const idServicio = validarIdQuery(query.id_servicio, 'id_servicio');

  const opts = {
    idEmpleado: alcance.idEmpleado,
    idServicio,
    estado,
  };

  const [porEstadoFilas, porEmpleado, porServicio] = await Promise.all([
    reportesModel.obtenerCitasPorEstado(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerCitasPorEmpleado(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      opts
    ),
    reportesModel.obtenerServiciosMasSolicitados(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      { ...opts, limite: 50 }
    ),
  ]);

  const citas_por_estado = {};
  for (const est of ESTADOS_CITA_VALIDOS) {
    citas_por_estado[est] = 0;
  }
  let total_citas = 0;
  for (const fila of porEstadoFilas) {
    const n = Number(fila.total);
    citas_por_estado[fila.estado] = n;
    total_citas += n;
  }

  return {
    zona_horaria: ZONA_HORARIA,
    barberia: alcance.barberia,
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
      id_empleado: alcance.idEmpleado,
      id_servicio: idServicio,
      estado,
    },
    resumen: {
      total_citas,
      atendidas: citas_por_estado.completada,
      canceladas: citas_por_estado.cancelada,
      inasistencias: citas_por_estado.no_asistio,
    },
    citas_por_estado,
    citas_por_empleado: porEmpleado.map((e) => ({
      id_empleado: e.id_empleado,
      nombre: e.nombre,
      total_citas: Number(e.total_citas),
      completadas: Number(e.completadas),
      canceladas: Number(e.canceladas),
      inasistencias: Number(e.inasistencias),
    })),
    citas_por_servicio: porServicio.map((s) => ({
      id_servicio: s.id_servicio,
      nombre: s.nombre,
      cantidad_solicitudes: Number(s.cantidad_solicitudes),
    })),
  };
}

// GET /api/reportes/inventario — Solo Administrador
async function obtenerReporteInventario(idUsuarioAdmin, query = {}) {
  const barberia = await obtenerBarberiaDeAdmin(idUsuarioAdmin);
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });
  const idProducto = validarIdQuery(query.id_producto, 'id_producto');

  const tipo_producto =
    typeof query.tipo_producto === 'string' && query.tipo_producto.trim()
      ? query.tipo_producto.trim().toLowerCase()
      : null;

  const soloStockBajo = query.stock_bajo === '1';

  const [productosFilas, stockBajoFilas, movsFilas] = await Promise.all([
    productosModel.listarProductosPorBarberia(barberia.id_barberia, {
      tipo_producto,
      soloStockBajo,
    }),
    reportesModel.obtenerProductosStockBajo(barberia.id_barberia),
    reportesModel.obtenerResumenMovimientos(
      barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      idProducto
    ),
  ]);

  const resumen_movimientos = {};
  for (const tipo of TIPOS_MOVIMIENTO) {
    resumen_movimientos[tipo] = {
      cantidad_movimientos: 0,
      total_unidades: 0,
    };
  }
  for (const m of movsFilas) {
    resumen_movimientos[m.tipo_movimiento] = {
      cantidad_movimientos: Number(m.cantidad_movimientos),
      total_unidades: Number(m.total_unidades),
    };
  }

  return {
    zona_horaria: ZONA_HORARIA,
    barberia: {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
    },
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
      tipo_producto,
      stock_bajo: soloStockBajo,
      id_producto: idProducto,
    },
    existencias_actuales: productosFilas.map((p) => ({
      id_producto: p.id_producto,
      nombre: p.nombre,
      tipo_producto: p.tipo_producto,
      unidad_medida: p.unidad_medida,
      stock_actual: Number(p.stock_actual),
      stock_minimo: Number(p.stock_minimo),
      alerta_stock_bajo: Number(p.stock_actual) <= Number(p.stock_minimo),
      estado: p.estado,
    })),
    productos_stock_bajo: stockBajoFilas.map((p) => ({
      id_producto: p.id_producto,
      nombre: p.nombre,
      tipo_producto: p.tipo_producto,
      unidad_medida: p.unidad_medida,
      stock_actual: Number(p.stock_actual),
      stock_minimo: Number(p.stock_minimo),
    })),
    resumen_movimientos,
  };
}

// GET /api/reportes/empleados — Administrador y Barbero (propia actividad)
async function obtenerReporteEmpleados(usuario, query = {}) {
  const alcance = await resolverAlcanceReporte(usuario, query);
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });

  const [citasPorEmp, ventasPorEmp] = await Promise.all([
    reportesModel.obtenerCitasPorEmpleado(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      { idEmpleado: alcance.idEmpleado }
    ),
    reportesModel.obtenerVentasPorEmpleado(
      alcance.barberia.id_barberia,
      fechaDesde,
      fechaHasta,
      { idEmpleado: alcance.idEmpleado }
    ),
  ]);

  const mapa = new Map();
  for (const c of citasPorEmp) {
    mapa.set(c.id_empleado, {
      id_empleado: c.id_empleado,
      nombre: c.nombre,
      citas_completadas: Number(c.completadas),
      ventas_registradas: 0,
      ingresos_ventas: 0,
      servicios_realizados: 0,
    });
  }
  for (const v of ventasPorEmp) {
    if (!mapa.has(v.id_empleado)) {
      mapa.set(v.id_empleado, {
        id_empleado: v.id_empleado,
        nombre: v.nombre,
        citas_completadas: 0,
        ventas_registradas: 0,
        ingresos_ventas: 0,
        servicios_realizados: 0,
      });
    }
    const item = mapa.get(v.id_empleado);
    item.ventas_registradas = Number(v.cantidad_ventas);
    item.ingresos_ventas = Number(v.ingresos_generados);
    item.servicios_realizados = Number(v.servicios_realizados);
  }

  return {
    zona_horaria: ZONA_HORARIA,
    barberia: alcance.barberia,
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
      id_empleado: alcance.idEmpleado,
    },
    empleados: [...mapa.values()].sort(
      (a, b) =>
        b.ingresos_ventas - a.ingresos_ventas ||
        b.citas_completadas - a.citas_completadas ||
        a.nombre.localeCompare(b.nombre)
    ),
  };
}

const ESTADOS_SUSCRIPCION_VALIDOS = new Set([
  'pendiente',
  'activa',
  'vencida',
  'cancelada',
]);

function formatearPagoSuscripcion(p) {
  return {
    id_suscripcion: p.id_suscripcion,
    barberia: {
      id_barberia: p.id_barberia,
      nombre: p.barberia_nombre,
    },
    registrado_por: {
      id_usuario: p.registrado_por,
      nombre: p.registrado_por_nombre,
    },
    fecha_inicio: p.fecha_inicio,
    fecha_vencimiento: p.fecha_vencimiento,
    valor: Number(p.valor),
    fecha_pago: p.fecha_pago,
    referencia_pago: p.referencia_pago,
    estado: p.estado,
  };
}

// GET /api/reportes/superadmin/dashboard — Exclusivo Superadministrador
// Calcula ingresos reales de suscripciones sin mezclar ventas internas de las barberías
async function obtenerDashboardSuperadmin(query = {}) {
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });

  const [
    barberiasResumen,
    suscripcionesResumen,
    proximasAVencer,
    usuariosPorRol,
    ingresosSuscripciones,
    nuevasBarberiasPorMes,
    ingresosMensuales,
    historialPagos,
  ] = await Promise.all([
    reportesModel.obtenerResumenBarberiasGlobal(),
    reportesModel.obtenerResumenSuscripcionesGlobal(),
    reportesModel.obtenerSuscripcionesProximasAVencer(),
    reportesModel.obtenerUsuariosPorRolGlobal(),
    reportesModel.obtenerIngresosSuscripcionesGlobal(fechaDesde, fechaHasta),
    reportesModel.obtenerNuevasBarberiasPorMes(fechaDesde, fechaHasta),
    reportesModel.obtenerIngresosMensualesSuscripciones(fechaDesde, fechaHasta),
    reportesModel.obtenerHistorialPagosSuscripciones({
      fechaDesde,
      fechaHasta,
    }),
  ]);

  return {
    zona_horaria: ZONA_HORARIA,
    fecha_consulta: obtenerAhoraBogota().fecha,
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
    },
    barberias: {
      total: Number(barberiasResumen.total),
      activas: Number(barberiasResumen.activas),
      inactivas: Number(barberiasResumen.inactivas),
    },
    suscripciones: {
      vigentes: Number(suscripcionesResumen.vigentes),
      vencidas: Number(suscripcionesResumen.vencidas),
      proximas_a_vencer: Number(suscripcionesResumen.proximas_a_vencer),
      detalle_proximas_a_vencer: proximasAVencer.map((s) => ({
        id_suscripcion: s.id_suscripcion,
        id_barberia: s.id_barberia,
        barberia_nombre: s.barberia_nombre,
        fecha_inicio: s.fecha_inicio,
        fecha_vencimiento: s.fecha_vencimiento,
        dias_restantes: Number(s.dias_restantes),
        valor: Number(s.valor),
        estado: s.estado,
      })),
    },
    usuarios_por_rol: usuariosPorRol.map((u) => ({
      id_rol: u.id_rol,
      rol: u.rol,
      total: Number(u.total),
    })),
    ingresos_suscripciones: {
      total_ingresos: Number(ingresosSuscripciones.total_ingresos),
      total_pagos: Number(ingresosSuscripciones.total_pagos),
    },
    graficas: {
      nuevas_barberias_por_mes: nuevasBarberiasPorMes.map((b) => ({
        mes: b.mes,
        cantidad: Number(b.cantidad),
      })),
      ingresos_mensuales_suscripciones: ingresosMensuales.map((m) => ({
        mes: m.mes,
        cantidad_pagos: Number(m.cantidad_pagos),
        ingresos: Number(m.ingresos),
      })),
    },
    historial_pagos: historialPagos.map(formatearPagoSuscripcion),
  };
}

// GET /api/reportes/superadmin/pagos — Historial filtrable de pagos y renovaciones
async function obtenerHistorialPagosSuperadmin(query = {}) {
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde,
    fecha_hasta: query.fecha_hasta,
  });
  const idBarberia = validarIdQuery(query.id_barberia, 'id_barberia');

  let estado = null;
  if (query.estado !== undefined && query.estado !== null && query.estado !== '') {
    if (
      typeof query.estado !== 'string' ||
      !ESTADOS_SUSCRIPCION_VALIDOS.has(query.estado.trim().toLowerCase())
    ) {
      throw crearError(
        'El filtro estado debe ser pendiente, activa, vencida o cancelada',
        400
      );
    }
    estado = query.estado.trim().toLowerCase();
  }

  const filas = await reportesModel.obtenerHistorialPagosSuscripciones({
    fechaDesde,
    fechaHasta,
    idBarberia,
    estado,
  });

  const pagos = filas.map(formatearPagoSuscripcion);

  const total_ingresos = pagos
    .filter(
      (p) =>
        p.fecha_pago !== null &&
        (p.estado === 'activa' || p.estado === 'vencida')
    )
    .reduce((acc, p) => acc + p.valor, 0);

  return {
    zona_horaria: ZONA_HORARIA,
    filtros: {
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
      id_barberia: idBarberia,
      estado,
    },
    resumen: {
      total_registros: pagos.length,
      total_ingresos: Math.round((total_ingresos + Number.EPSILON) * 100) / 100,
    },
    pagos,
  };
}

module.exports = {
  obtenerDashboard,
  obtenerReporteVentas,
  obtenerReporteCitas,
  obtenerReporteInventario,
  obtenerReporteEmpleados,
  obtenerDashboardSuperadmin,
  obtenerHistorialPagosSuperadmin,
};
