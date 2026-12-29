const pool = require('../config/db');
const productosModel = require('../models/productos.model');
const movimientosModel = require('../models/movimientos.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');

const TIPOS_MOVIMIENTO_MANUALES = new Set([
  'entrada',
  'salida',
  'consumo',
  'ajuste',
]);
const TIPOS_MOVIMIENTO_HISTORIAL = new Set([
  'entrada',
  'salida',
  'consumo',
  'venta',
  'ajuste',
  'devolucion',
]);
const DIRECCIONES_AJUSTE = new Set(['incremento', 'decremento']);
const CAMPOS_PERMITIDOS = new Set([
  'id_producto',
  'tipo_movimiento',
  'cantidad',
  'stock_resultante',
  'direccion',
  'motivo',
]);

function validarDecimal3(valor, nombreCampo, exigirPositivo) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw crearError(`${nombreCampo} debe ser un número válido`, 400);
  }
  if (exigirPositivo ? valor <= 0 : valor < 0) {
    throw crearError(
      exigirPositivo
        ? `${nombreCampo} debe ser mayor que cero`
        : `${nombreCampo} debe ser mayor o igual que cero`,
      400
    );
  }
  if (Math.abs(valor * 1000 - Math.round(valor * 1000)) > 1e-6) {
    throw crearError(
      `${nombreCampo} solo puede tener hasta 3 decimales`,
      400
    );
  }
  return Math.round(valor * 1000); // milésimas enteras para evitar errores de punto flotante
}

function validarFechaFiltro(valor, nombreCampo) {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }
  if (typeof valor !== 'string') {
    throw crearError(`El filtro ${nombreCampo} no es válido`, 400);
  }
  const texto = valor.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    throw crearError(`El filtro ${nombreCampo} debe tener formato YYYY-MM-DD`, 400);
  }
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    throw crearError(`El filtro ${nombreCampo} no corresponde a una fecha válida`, 400);
  }
  return texto;
}

function formatearMovimiento(fila) {
  const stockActual = Number(fila.stock_actual);
  const stockMinimo = Number(fila.stock_minimo);
  return {
    id_movimiento: fila.id_movimiento,
    id_producto: fila.id_producto,
    producto: {
      id_producto: fila.id_producto,
      nombre: fila.producto_nombre,
      unidad_medida: fila.unidad_medida,
      tipo_producto: fila.tipo_producto,
      stock_actual: stockActual,
      stock_minimo: stockMinimo,
      alerta_stock_bajo: stockActual <= stockMinimo,
    },
    usuario_responsable: {
      id_usuario: fila.id_usuario,
      nombre: fila.usuario_nombre,
    },
    id_detalle_venta: fila.id_detalle_venta,
    tipo_movimiento: fila.tipo_movimiento,
    cantidad: Number(fila.cantidad),
    stock_anterior: Number(fila.stock_anterior),
    stock_resultante: Number(fila.stock_resultante),
    motivo: fila.motivo,
    fecha_movimiento: fila.fecha_movimiento,
  };
}

function validarDatosMovimiento(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del movimiento son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter((c) => !CAMPOS_PERMITIDOS.has(c));
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}`,
      400
    );
  }

  if (
    typeof datos.id_producto !== 'number' ||
    !Number.isSafeInteger(datos.id_producto) ||
    datos.id_producto <= 0
  ) {
    throw crearError('El id_producto debe ser un número entero positivo', 400);
  }

  if (typeof datos.tipo_movimiento !== 'string') {
    throw crearError(
      'El tipo_movimiento es obligatorio (entrada, salida, consumo o ajuste)',
      400
    );
  }
  const tipo_movimiento = datos.tipo_movimiento.trim().toLowerCase();
  if (!TIPOS_MOVIMIENTO_MANUALES.has(tipo_movimiento)) {
    throw crearError(
      'El tipo_movimiento debe ser entrada, salida, consumo o ajuste (venta y devolucion se gestionan en M7)',
      400
    );
  }

  if (typeof datos.motivo !== 'string' || !datos.motivo.trim()) {
    throw crearError('El motivo del movimiento es obligatorio', 400);
  }
  const motivo = datos.motivo.trim();
  if (motivo.length > 255) {
    throw crearError('El motivo no puede superar 255 caracteres', 400);
  }

  const resultado = {
    id_producto: datos.id_producto,
    tipo_movimiento,
    motivo,
    cantidadMil: null,
    stockResultanteMil: null,
    direccion: null,
  };

  if (tipo_movimiento === 'ajuste') {
    const tieneStockRes =
      datos.stock_resultante !== undefined && datos.stock_resultante !== null;
    const tieneCant = datos.cantidad !== undefined && datos.cantidad !== null;

    if (tieneStockRes === tieneCant) {
      throw crearError(
        'Para ajuste debe enviar únicamente stock_resultante o bien cantidad junto con direccion (incremento/decremento)',
        400
      );
    }

    if (tieneStockRes) {
      resultado.stockResultanteMil = validarDecimal3(
        datos.stock_resultante,
        'stock_resultante',
        false
      );
    } else {
      resultado.cantidadMil = validarDecimal3(datos.cantidad, 'cantidad', true);
      if (
        typeof datos.direccion !== 'string' ||
        !DIRECCIONES_AJUSTE.has(datos.direccion.trim().toLowerCase())
      ) {
        throw crearError(
          'Para ajustar con cantidad debe indicar direccion: incremento o decremento',
          400
        );
      }
      resultado.direccion = datos.direccion.trim().toLowerCase();
    }
  } else {
    resultado.cantidadMil = validarDecimal3(datos.cantidad, 'cantidad', true);
  }

  return resultado;
}

// POST /api/productos/movimientos (solo Administrador con suscripción vigente)
async function registrarMovimiento(idUsuarioAdmin, datos) {
  const validado = validarDatosMovimiento(datos);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    // Bloqueo FOR UPDATE sobre el producto para evitar condiciones de carrera en existencias
    const producto = await productosModel.buscarProductoPorIdYBarberia(
      validado.id_producto,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!producto) {
      throw crearError('Producto no encontrado en esta barbería', 404);
    }

    if (
      validado.tipo_movimiento === 'consumo' &&
      producto.tipo_producto === 'venta'
    ) {
      throw crearError(
        `El producto "${producto.nombre}" es exclusivo para venta y no permite salidas por consumo interno`,
        409
      );
    }

    const stockAnteriorMil = Math.round(Number(producto.stock_actual) * 1000);
    let stockResultanteMil;
    let cantidadMil;

    if (validado.tipo_movimiento === 'entrada') {
      cantidadMil = validado.cantidadMil;
      stockResultanteMil = stockAnteriorMil + cantidadMil;
    } else if (
      validado.tipo_movimiento === 'salida' ||
      validado.tipo_movimiento === 'consumo'
    ) {
      cantidadMil = validado.cantidadMil;
      stockResultanteMil = stockAnteriorMil - cantidadMil;
    } else if (validado.stockResultanteMil !== null) {
      stockResultanteMil = validado.stockResultanteMil;
      cantidadMil = Math.abs(stockResultanteMil - stockAnteriorMil);
      if (cantidadMil === 0) {
        throw crearError(
          'El stock_resultante coincide con el stock actual; no hay diferencia para ajustar',
          400
        );
      }
    } else {
      cantidadMil = validado.cantidadMil;
      stockResultanteMil =
        validado.direccion === 'incremento'
          ? stockAnteriorMil + cantidadMil
          : stockAnteriorMil - cantidadMil;
    }

    if (stockResultanteMil < 0) {
      throw crearError(
        `Stock insuficiente para "${producto.nombre}". Existencias actuales: ${stockAnteriorMil / 1000}, cantidad solicitada: ${cantidadMil / 1000}`,
        409
      );
    }

    const stockAnterior = stockAnteriorMil / 1000;
    const stockResultante = stockResultanteMil / 1000;
    const cantidad = cantidadMil / 1000;

    await productosModel.actualizarStockProducto(
      producto.id_producto,
      barberiaAdmin.id_barberia,
      stockResultante,
      connection
    );

    const idMovimiento = await movimientosModel.crearMovimiento(
      {
        id_producto: producto.id_producto,
        id_usuario: idUsuarioAdmin,
        id_detalle_venta: null,
        tipo_movimiento: validado.tipo_movimiento,
        cantidad,
        stock_anterior: stockAnterior,
        stock_resultante: stockResultante,
        motivo: validado.motivo,
      },
      connection
    );

    const fila = await movimientosModel.buscarMovimientoPorIdYBarberia(
      idMovimiento,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearMovimiento(fila);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// GET /api/productos/movimientos y GET /api/productos/:id/movimientos
async function listarMovimientos(idUsuarioAdmin, query = {}, idProductoParam = null) {
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  let idProducto = null;
  const rawId = idProductoParam !== null ? idProductoParam : query.id_producto;
  if (rawId !== undefined && rawId !== null && rawId !== '') {
    if (typeof rawId !== 'string' || !/^\d+$/.test(rawId.trim())) {
      throw crearError('El filtro id_producto no es válido', 400);
    }
    idProducto = Number(rawId.trim());
    if (!Number.isSafeInteger(idProducto) || idProducto <= 0) {
      throw crearError('El filtro id_producto no es válido', 400);
    }
    const prod = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia
    );
    if (!prod) {
      throw crearError('Producto no encontrado en esta barbería', 404);
    }
  }

  let tipoMovimiento = null;
  if (
    query.tipo_movimiento !== undefined &&
    query.tipo_movimiento !== null &&
    query.tipo_movimiento !== ''
  ) {
    if (
      typeof query.tipo_movimiento !== 'string' ||
      !TIPOS_MOVIMIENTO_HISTORIAL.has(query.tipo_movimiento.trim().toLowerCase())
    ) {
      throw crearError(
        'El filtro tipo_movimiento no es válido',
        400
      );
    }
    tipoMovimiento = query.tipo_movimiento.trim().toLowerCase();
  }

  let fechaDesde = validarFechaFiltro(query.fecha_desde, 'fecha_desde');
  let fechaHasta = validarFechaFiltro(query.fecha_hasta, 'fecha_hasta');
  if (query.fecha !== undefined && query.fecha !== null && query.fecha !== '') {
    const fechaExacta = validarFechaFiltro(query.fecha, 'fecha');
    fechaDesde = fechaExacta;
    fechaHasta = fechaExacta;
  }
  if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
    throw crearError('fecha_desde no puede ser mayor que fecha_hasta', 400);
  }

  const filas = await movimientosModel.listarMovimientosPorBarberia(
    barberiaAdmin.id_barberia,
    { idProducto, tipoMovimiento, fechaDesde, fechaHasta }
  );

  return {
    barberia: {
      id_barberia: barberiaAdmin.id_barberia,
      nombre: barberiaAdmin.nombre,
    },
    movimientos: filas.map(formatearMovimiento),
  };
}

module.exports = {
  registrarMovimiento,
  listarMovimientos,
};
