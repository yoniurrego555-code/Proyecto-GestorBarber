const crypto = require('crypto');
const pool = require('../config/db');
const empleadosModel = require('../models/empleados.model');
const citasModel = require('../models/citas.model');
const productosModel = require('../models/productos.model');
const movimientosModel = require('../models/movimientos.model');
const ventasModel = require('../models/ventas.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');
const { obtenerServiciosActivosParaCita } = require('./servicios.service');

const TIPOS_VENTA_VALIDOS = new Set(['directa', 'cita']);
const METODOS_PAGO_VALIDOS = new Set(['efectivo', 'transferencia', 'tarjeta']);
const CAMPOS_PERMITIDOS_VENTA = new Set([
  'tipo_venta',
  'metodo_pago',
  'id_cliente',
  'id_cita',
  'detalles',
]);
const CAMPOS_PERMITIDOS_DETALLE = new Set([
  'tipo_detalle',
  'id_servicio',
  'id_producto',
  'id_empleado',
  'cantidad',
]);

// Identificador interno único exigido por NOT NULL UNIQUE (id_barberia, numero_comprobante)
function generarIdentificadorInterno(idBarberia) {
  const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const sufijo = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `V${idBarberia}-${fecha}-${sufijo}`;
}

function validarEnteroPositivo(valor, nombreCampo) {
  if (
    typeof valor !== 'number' ||
    !Number.isSafeInteger(valor) ||
    valor <= 0
  ) {
    throw crearError(`${nombreCampo} debe ser un número entero positivo`, 400);
  }
  return valor;
}

function validarCantidad(valor, esServicio) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) {
    throw crearError('La cantidad debe ser un número mayor que cero', 400);
  }
  if (esServicio && !Number.isInteger(valor)) {
    throw crearError('La cantidad de un servicio debe ser un entero positivo', 400);
  }
  if (Math.abs(valor * 1000 - Math.round(valor * 1000)) > 1e-6) {
    throw crearError('La cantidad solo puede tener hasta 3 decimales', 400);
  }
  return Math.round(valor * 1000) / 1000;
}

function redondearMoneda(valor) {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function formatearVenta({ venta, detalles }) {
  return {
    id_venta: venta.id_venta,
    id_barberia: venta.id_barberia,
    barberia: venta.barberia_nombre
      ? {
          id_barberia: venta.id_barberia,
          nombre: venta.barberia_nombre,
        }
      : undefined,
    numero_comprobante: venta.numero_comprobante,
    tipo_venta: venta.tipo_venta,
    metodo_pago: venta.metodo_pago,
    total: Number(venta.total),
    estado: venta.estado,
    fecha_venta: venta.fecha_venta,
    id_cita: venta.id_cita,
    cliente: venta.id_cliente
      ? {
          id_cliente: venta.id_cliente,
          nombre: venta.cliente_nombre,
        }
      : {
          tipo: 'ocasional',
          id_cliente: null,
          nombre: 'Cliente ocasional',
        },
    registrado_por: {
      id_usuario: venta.registrado_por,
      nombre: venta.registrado_por_nombre,
    },
    anulacion:
      venta.estado === 'anulada'
        ? {
            anulado_por: venta.anulado_por,
            anulado_por_nombre: venta.anulado_por_nombre,
            motivo_anulacion: venta.motivo_anulacion,
            fecha_anulacion: venta.fecha_anulacion,
          }
        : null,
    detalles: detalles.map((d) => ({
      id_detalle_venta: d.id_detalle_venta,
      tipo_detalle: d.tipo_detalle,
      id_servicio: d.id_servicio,
      id_producto: d.id_producto,
      empleado: d.id_empleado
        ? { id_empleado: d.id_empleado, nombre: d.empleado_nombre }
        : null,
      descripcion: d.descripcion,
      cantidad: Number(d.cantidad),
      precio_unitario: Number(d.precio_unitario),
      duracion_servicio: d.duracion_servicio,
      subtotal: Number(d.subtotal),
    })),
  };
}

function validarDatosEntradaVenta(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de la venta son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (c) => !CAMPOS_PERMITIDOS_VENTA.has(c)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}`,
      400
    );
  }

  if (
    typeof datos.tipo_venta !== 'string' ||
    !TIPOS_VENTA_VALIDOS.has(datos.tipo_venta.trim().toLowerCase())
  ) {
    throw crearError('El tipo_venta debe ser directa o cita', 400);
  }
  const tipo_venta = datos.tipo_venta.trim().toLowerCase();

  if (
    typeof datos.metodo_pago !== 'string' ||
    !METODOS_PAGO_VALIDOS.has(datos.metodo_pago.trim().toLowerCase())
  ) {
    throw crearError(
      'El metodo_pago debe ser efectivo, transferencia o tarjeta',
      400
    );
  }
  const metodo_pago = datos.metodo_pago.trim().toLowerCase();

  const id_cliente =
    datos.id_cliente === undefined || datos.id_cliente === null
      ? null
      : validarEnteroPositivo(datos.id_cliente, 'id_cliente');

  const id_cita =
    datos.id_cita === undefined || datos.id_cita === null
      ? null
      : validarEnteroPositivo(datos.id_cita, 'id_cita');

  if (tipo_venta === 'cita' && id_cita === null) {
    throw crearError('Debe indicar id_cita para una venta desde cita', 400);
  }
  if (tipo_venta === 'directa' && id_cita !== null) {
    throw crearError(
      'No se puede enviar id_cita en una venta de tipo directa',
      400
    );
  }

  const rawDetalles = datos.detalles === undefined ? [] : datos.detalles;
  if (!Array.isArray(rawDetalles)) {
    throw crearError('El campo detalles debe ser un arreglo', 400);
  }
  if (tipo_venta === 'directa' && rawDetalles.length === 0) {
    throw crearError(
      'Una venta directa debe incluir al menos un servicio o producto en detalles',
      400
    );
  }

  const detalles = rawDetalles.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw crearError(`El detalle #${idx + 1} no es válido`, 400);
    }
    const extra = Object.keys(item).filter(
      (c) => !CAMPOS_PERMITIDOS_DETALLE.has(c)
    );
    if (extra.length > 0) {
      throw crearError(
        `No está permitido enviar en detalles[${idx}]: ${extra.join(', ')}`,
        400
      );
    }
    if (
      item.tipo_detalle !== 'servicio' &&
      item.tipo_detalle !== 'producto'
    ) {
      throw crearError(
        `detalles[${idx}].tipo_detalle debe ser servicio o producto`,
        400
      );
    }
    if (item.tipo_detalle === 'servicio') {
      if (tipo_venta === 'cita') {
        throw crearError(
          'Los servicios de una venta desde cita se toman automáticamente de la cita completada',
          400
        );
      }
      if (item.id_producto !== undefined && item.id_producto !== null) {
        throw crearError(
          `detalles[${idx}] de tipo servicio no debe incluir id_producto`,
          400
        );
      }
      return {
        tipo_detalle: 'servicio',
        id_servicio: validarEnteroPositivo(item.id_servicio, 'id_servicio'),
        id_producto: null,
        id_empleado:
          item.id_empleado === undefined || item.id_empleado === null
            ? null
            : validarEnteroPositivo(item.id_empleado, 'id_empleado'),
        cantidad:
          item.cantidad === undefined ? 1 : validarCantidad(item.cantidad, true),
      };
    }

    if (item.id_servicio !== undefined && item.id_servicio !== null) {
      throw crearError(
        `detalles[${idx}] de tipo producto no debe incluir id_servicio`,
        400
      );
    }
    return {
      tipo_detalle: 'producto',
      id_servicio: null,
      id_producto: validarEnteroPositivo(item.id_producto, 'id_producto'),
      id_empleado:
        item.id_empleado === undefined || item.id_empleado === null
          ? null
          : validarEnteroPositivo(item.id_empleado, 'id_empleado'),
      cantidad: validarCantidad(item.cantidad, false),
    };
  });

  return {
    tipo_venta,
    metodo_pago,
    id_cliente,
    id_cita,
    detalles,
  };
}

// POST /api/ventas — Registro transaccional de venta directa o desde cita completada
async function registrarVenta(usuario, datos) {
  const entrada = validarDatosEntradaVenta(datos);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // 1. Validar rol, barbería y suscripción vigente
    let idBarberia;
    let idEmpleadoPropio = null;

    if (usuario.rol === 'Administrador') {
      const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
      idBarberia = barberia.id_barberia;
    } else if (usuario.rol === 'Empleado') {
      const empActivo = await empleadosModel.buscarEmpleadoActivoPorUsuario(
        usuario.id_usuario,
        connection
      );
      if (!empActivo) {
        throw crearError(
          'No se encontró un perfil de empleado activo para registrar ventas',
          403
        );
      }
      idBarberia = empActivo.id_barberia;
      idEmpleadoPropio = empActivo.id_empleado;
    } else {
      throw crearError('No tiene permisos para registrar ventas', 403);
    }

    await validarBarberiaOperativa(idBarberia, connection);

    let idClienteBarberia = null;
    const lineasPreparadas = [];

    // 2. Si proviene de cita completada, bloquear cita, impedir doble cobro y conservar precio original
    if (entrada.tipo_venta === 'cita') {
      const cita = await citasModel.buscarCitaPorIdYBarberia(
        entrada.id_cita,
        idBarberia,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada en esta barbería', 404);
      }
      if (usuario.rol === 'Empleado' && cita.id_empleado !== idEmpleadoPropio) {
        throw crearError(
          'Solo puede registrar la venta de las citas que tiene asignadas',
          403
        );
      }
      if (cita.estado !== 'completada') {
        throw crearError(
          `Solo se puede generar una venta desde una cita completada (estado actual: ${cita.estado})`,
          409
        );
      }

      const ventaExistente = await ventasModel.buscarVentaRegistradaPorCita(
        cita.id_cita,
        connection
      );
      if (ventaExistente) {
        throw crearError(
          `La cita #${cita.id_cita} ya fue cobrada en la venta #${ventaExistente.id_venta}`,
          409
        );
      }

      idClienteBarberia = cita.id_cliente_barberia;

      const detallesCita = await ventasModel.listarDetallesCita(
        cita.id_cita,
        connection
      );
      if (detallesCita.length === 0) {
        throw crearError(
          'La cita no tiene servicios registrados en detalle_cita para facturar',
          409
        );
      }

      for (const dc of detallesCita) {
        const precioUnit = Number(dc.precio_pactado);
        const subtotal = redondearMoneda(precioUnit * 1);
        lineasPreparadas.push({
          tipo_detalle: 'servicio',
          id_servicio: dc.id_servicio,
          id_producto: null,
          id_empleado: cita.id_empleado,
          descripcion: dc.servicio_nombre,
          cantidad: 1,
          precio_unitario: precioUnit,
          duracion_servicio: dc.duracion_pactada,
          subtotal,
        });
      }
    } else if (entrada.id_cliente !== null) {
      const vinculo = await citasModel.buscarVinculoActivoPorClienteYBarberia(
        entrada.id_cliente,
        idBarberia,
        connection,
        false
      );
      if (!vinculo) {
        throw crearError(
          'El cliente indicado no se encuentra vinculado activamente a esta barbería',
          404
        );
      }
      idClienteBarberia = vinculo.id_cliente_barberia;
    }

    // 3. Procesar servicios directos (si aplica)
    const detallesServicios = entrada.detalles.filter(
      (d) => d.tipo_detalle === 'servicio'
    );
    if (detallesServicios.length > 0) {
      const idsServicios = detallesServicios.map((d) => d.id_servicio);
      const serviciosActivos = await obtenerServiciosActivosParaCita(
        idBarberia,
        idsServicios,
        connection
      );
      const mapaServicios = new Map(
        serviciosActivos.map((s) => [s.id_servicio, s])
      );

      for (const det of detallesServicios) {
        let idEmp = det.id_empleado;
        if (usuario.rol === 'Empleado') {
          if (idEmp !== null && idEmp !== idEmpleadoPropio) {
            throw crearError(
              'El barbero solo puede registrar servicios atendidos por sí mismo',
              403
            );
          }
          idEmp = idEmpleadoPropio;
        }
        if (idEmp === null) {
          throw crearError(
            'Debe indicar id_empleado para cada servicio en una venta directa',
            400
          );
        }

        const emp = await empleadosModel.buscarEmpleadoPorIdYBarberia(
          idEmp,
          idBarberia,
          connection,
          false
        );
        if (
          !emp ||
          Number(emp.empleado_estado) !== 1 ||
          emp.vinculo_estado !== 'activa' ||
          Number(emp.usuario_estado) !== 1
        ) {
          throw crearError(
            'El barbero asignado al servicio no está activo en esta barbería',
            409
          );
        }

        const srv = mapaServicios.get(det.id_servicio);
        const subtotal = redondearMoneda(srv.precio * det.cantidad);
        lineasPreparadas.push({
          tipo_detalle: 'servicio',
          id_servicio: srv.id_servicio,
          id_producto: null,
          id_empleado: idEmp,
          descripcion: srv.nombre,
          cantidad: det.cantidad,
          precio_unitario: srv.precio,
          duracion_servicio: srv.duracion,
          subtotal,
        });
      }
    }

    // 4. Procesar productos (bloqueo FOR UPDATE en orden ascendente, valida tipo venta/mixto y stock)
    const detallesProductos = entrada.detalles.filter(
      (d) => d.tipo_detalle === 'producto'
    );
    const mapaProductosLock = new Map();
    const consumoPorProductoMil = new Map();

    if (detallesProductos.length > 0) {
      const idsProductosOrdenados = [
        ...new Set(detallesProductos.map((d) => d.id_producto)),
      ].sort((a, b) => a - b);

      for (const idProd of idsProductosOrdenados) {
        const prod = await productosModel.buscarProductoPorIdYBarberia(
          idProd,
          idBarberia,
          connection,
          true
        );
        if (!prod) {
          throw crearError(
            `Producto #${idProd} no encontrado en esta barbería`,
            404
          );
        }
        if (Number(prod.estado) !== 1) {
          throw crearError(
            `El producto "${prod.nombre}" se encuentra desactivado y no puede venderse`,
            409
          );
        }
        if (prod.tipo_producto === 'interno') {
          throw crearError(
            `El producto "${prod.nombre}" es de consumo interno y no está habilitado para la venta`,
            409
          );
        }
        if (prod.precio_venta === null) {
          throw crearError(
            `El producto "${prod.nombre}" no tiene un precio de venta configurado`,
            409
          );
        }
        mapaProductosLock.set(idProd, prod);
        consumoPorProductoMil.set(idProd, 0);
      }

      for (const det of detallesProductos) {
        const prod = mapaProductosLock.get(det.id_producto);
        const cantMil = Math.round(det.cantidad * 1000);
        const acumulado = consumoPorProductoMil.get(det.id_producto) + cantMil;
        const stockMil = Math.round(Number(prod.stock_actual) * 1000);
        if (acumulado > stockMil) {
          throw crearError(
            `Existencias insuficientes para "${prod.nombre}". Stock actual: ${stockMil / 1000}, solicitado: ${acumulado / 1000}`,
            409
          );
        }
        consumoPorProductoMil.set(det.id_producto, acumulado);

        const precioUnit = Number(prod.precio_venta);
        const subtotal = redondearMoneda(precioUnit * det.cantidad);
        lineasPreparadas.push({
          tipo_detalle: 'producto',
          id_servicio: null,
          id_producto: prod.id_producto,
          id_empleado: det.id_empleado || idEmpleadoPropio || null,
          descripcion: prod.nombre,
          cantidad: det.cantidad,
          precio_unitario: precioUnit,
          duracion_servicio: null,
          subtotal,
        });
      }
    }

    // 5. Calcular total estrictamente en el backend
    const total = redondearMoneda(
      lineasPreparadas.reduce((acc, l) => acc + l.subtotal, 0)
    );

    const numeroComprobante = generarIdentificadorInterno(idBarberia);
    const idVenta = await ventasModel.crearVenta(
      {
        id_barberia: idBarberia,
        id_cliente_barberia: idClienteBarberia,
        id_cita: entrada.id_cita,
        registrado_por: usuario.id_usuario,
        numero_comprobante: numeroComprobante,
        tipo_venta: entrada.tipo_venta,
        metodo_pago: entrada.metodo_pago,
        total,
      },
      connection
    );

    // 6. Insertar detalle_venta y descontar automáticamente inventario con movimiento 'venta'
    const stockCorrienteMil = new Map();
    for (const [idProd, prod] of mapaProductosLock.entries()) {
      stockCorrienteMil.set(idProd, Math.round(Number(prod.stock_actual) * 1000));
    }

    for (const linea of lineasPreparadas) {
      const idDetalleVenta = await ventasModel.crearDetalleVenta(
        { id_venta: idVenta, ...linea },
        connection
      );

      if (linea.tipo_detalle === 'producto') {
        const stockAnteriorMil = stockCorrienteMil.get(linea.id_producto);
        const cantMil = Math.round(linea.cantidad * 1000);
        const stockResultanteMil = stockAnteriorMil - cantMil;
        stockCorrienteMil.set(linea.id_producto, stockResultanteMil);

        await productosModel.actualizarStockProducto(
          linea.id_producto,
          idBarberia,
          stockResultanteMil / 1000,
          connection
        );

        await movimientosModel.crearMovimiento(
          {
            id_producto: linea.id_producto,
            id_usuario: usuario.id_usuario,
            id_detalle_venta: idDetalleVenta,
            tipo_movimiento: 'venta',
            cantidad: linea.cantidad,
            stock_anterior: stockAnteriorMil / 1000,
            stock_resultante: stockResultanteMil / 1000,
            motivo: `Venta #${idVenta} (${numeroComprobante})`,
          },
          connection
        );
      }
    }

    const completa = await ventasModel.buscarVentaPorIdYBarberia(
      idVenta,
      idBarberia,
      connection
    );

    await connection.commit();
    return formatearVenta(completa);
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY' && error.message.includes('cita_vigente')) {
      throw crearError('Esta cita ya tiene una venta registrada', 409);
    }

    throw error;
  } finally {
    connection.release();
  }
}

const ESTADOS_VENTA_VALIDOS = new Set(['registrada', 'anulada']);

function validarIdParam(idParam, etiqueta) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam.trim())) {
    throw crearError(`El ${etiqueta} no es válido`, 400);
  }
  const id = Number(idParam.trim());
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError(`El ${etiqueta} no es válido`, 400);
  }
  return id;
}

function validarFechaQuery(valor) {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }
  if (typeof valor !== 'string') {
    throw crearError('El filtro fecha no es válido', 400);
  }
  const texto = valor.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    throw crearError('El filtro fecha debe tener formato YYYY-MM-DD', 400);
  }
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const fechaUtc = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fechaUtc.getUTCFullYear() !== anio ||
    fechaUtc.getUTCMonth() !== mes - 1 ||
    fechaUtc.getUTCDate() !== dia
  ) {
    throw crearError('El filtro fecha no corresponde a una fecha válida', 400);
  }
  return texto;
}

// GET /api/ventas — Listado de ventas con resumen de ingresos efectivos (excluye anuladas)
async function listarVentas(usuario, query = {}) {
  let idBarberia;
  let idEmpleadoFiltro = null;
  let idUsuarioRegistrador = null;

  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    idBarberia = barberia.id_barberia;

    if (query.id_empleado !== undefined && query.id_empleado !== '') {
      idEmpleadoFiltro = validarIdParam(query.id_empleado, 'filtro id_empleado');
    }
  } else if (usuario.rol === 'Empleado') {
    const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!empleado) {
      throw crearError(
        'No se encontró un perfil de empleado activo para consultar ventas',
        403
      );
    }
    if (query.id_empleado !== undefined && query.id_empleado !== '') {
      throw crearError(
        'Solo el administrador puede filtrar las ventas por empleado',
        403
      );
    }
    idBarberia = empleado.id_barberia;
    idEmpleadoFiltro = empleado.id_empleado;
    idUsuarioRegistrador = usuario.id_usuario;
  } else {
    throw crearError('No tiene permisos para consultar ventas', 403);
  }

  const fecha = validarFechaQuery(query.fecha);

  let metodoPago = null;
  if (
    query.metodo_pago !== undefined &&
    query.metodo_pago !== null &&
    query.metodo_pago !== ''
  ) {
    if (
      typeof query.metodo_pago !== 'string' ||
      !METODOS_PAGO_VALIDOS.has(query.metodo_pago.trim().toLowerCase())
    ) {
      throw crearError(
        'El filtro metodo_pago debe ser efectivo, transferencia o tarjeta',
        400
      );
    }
    metodoPago = query.metodo_pago.trim().toLowerCase();
  }

  let estado = null;
  if (query.estado !== undefined && query.estado !== null && query.estado !== '') {
    if (
      typeof query.estado !== 'string' ||
      !ESTADOS_VENTA_VALIDOS.has(query.estado.trim().toLowerCase())
    ) {
      throw crearError('El filtro estado debe ser registrada o anulada', 400);
    }
    estado = query.estado.trim().toLowerCase();
  }

  const registros = await ventasModel.listarVentasPorBarberia(idBarberia, {
    fechaDesde: fecha,
    fechaHasta: fecha,
    idEmpleado: idEmpleadoFiltro,
    idUsuarioRegistrador,
    metodoPago,
    estado,
  });

  const ventas = registros.map(formatearVenta);
  let total_registradas = 0;
  let total_anuladas = 0;
  let ingresos_efectivos = 0;

  for (const v of ventas) {
    if (v.estado === 'registrada') {
      total_registradas += 1;
      ingresos_efectivos = redondearMoneda(ingresos_efectivos + v.total);
    } else if (v.estado === 'anulada') {
      total_anuladas += 1;
    }
  }

  return {
    resumen: {
      total_ventas: ventas.length,
      total_registradas,
      total_anuladas,
      ingresos_efectivos,
    },
    ventas,
  };
}

// GET /api/ventas/:id — Consulta el detalle de una venta según rol y barbería
async function obtenerVentaPorId(usuario, idParam) {
  const idVenta = validarIdParam(idParam, 'ID de la venta');

  let idBarberia;
  let idEmpleadoPropio = null;

  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    idBarberia = barberia.id_barberia;
  } else if (usuario.rol === 'Empleado') {
    const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!empleado) {
      throw crearError(
        'No se encontró un perfil de empleado activo para consultar ventas',
        403
      );
    }
    idBarberia = empleado.id_barberia;
    idEmpleadoPropio = empleado.id_empleado;
  } else {
    throw crearError('No tiene permisos para consultar ventas', 403);
  }

  const registro = await ventasModel.buscarVentaPorIdYBarberia(idVenta, idBarberia);
  if (!registro) {
    throw crearError('Venta no encontrada en esta barbería', 404);
  }

  if (usuario.rol === 'Empleado') {
    const esRegistrador = registro.venta.registrado_por === usuario.id_usuario;
    const atiendeServicio = registro.detalles.some(
      (d) => d.id_empleado === idEmpleadoPropio
    );
    if (!esRegistrador && !atiendeServicio) {
      throw crearError('No tiene permisos para consultar esta venta', 403);
    }
  }

  return formatearVenta(registro);
}

// PATCH /api/ventas/:id/anular — Anulación lógica transaccional con devolución automática de stock
async function anularVenta(idUsuarioAdmin, idParam, datos) {
  const idVenta = validarIdParam(idParam, 'ID de la venta');

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de anulación son obligatorios', 400);
  }
  const extra = Object.keys(datos).filter((c) => c !== 'motivo');
  if (extra.length > 0) {
    throw crearError(
      `No está permitido enviar: ${extra.join(', ')}. Solo se permite motivo`,
      400
    );
  }
  if (typeof datos.motivo !== 'string' || !datos.motivo.trim()) {
    throw crearError('El motivo de anulación es obligatorio', 400);
  }
  const motivo = datos.motivo.trim();
  if (motivo.length > 255) {
    throw crearError('El motivo no puede superar 255 caracteres', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    const registro = await ventasModel.buscarVentaPorIdYBarberia(
      idVenta,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!registro) {
      throw crearError('Venta no encontrada en esta barbería', 404);
    }

    if (registro.venta.estado === 'anulada') {
      throw crearError('Esta venta ya se encuentra anulada', 409);
    }

    // Devolver existencias de los productos vendidos y registrar movimiento 'devolucion'
    const detallesProductos = registro.detalles.filter(
      (d) => d.tipo_detalle === 'producto' && d.id_producto !== null
    );

    if (detallesProductos.length > 0) {
      const idsProductosOrdenados = [
        ...new Set(detallesProductos.map((d) => d.id_producto)),
      ].sort((a, b) => a - b);

      const stockCorrienteMil = new Map();
      for (const idProd of idsProductosOrdenados) {
        const prod = await productosModel.buscarProductoPorIdYBarberia(
          idProd,
          barberiaAdmin.id_barberia,
          connection,
          true
        );
        if (prod) {
          stockCorrienteMil.set(idProd, Math.round(Number(prod.stock_actual) * 1000));
        }
      }

      for (const det of detallesProductos) {
        if (!stockCorrienteMil.has(det.id_producto)) {
          continue;
        }
        const stockAnteriorMil = stockCorrienteMil.get(det.id_producto);
        const cantMil = Math.round(Number(det.cantidad) * 1000);
        const stockResultanteMil = stockAnteriorMil + cantMil;
        stockCorrienteMil.set(det.id_producto, stockResultanteMil);

        await productosModel.actualizarStockProducto(
          det.id_producto,
          barberiaAdmin.id_barberia,
          stockResultanteMil / 1000,
          connection
        );

        await movimientosModel.crearMovimiento(
          {
            id_producto: det.id_producto,
            id_usuario: idUsuarioAdmin,
            id_detalle_venta: det.id_detalle_venta,
            tipo_movimiento: 'devolucion',
            cantidad: Number(det.cantidad),
            stock_anterior: stockAnteriorMil / 1000,
            stock_resultante: stockResultanteMil / 1000,
            motivo: `Anulación venta #${idVenta}: ${motivo}`.slice(0, 255),
          },
          connection
        );
      }
    }

    await ventasModel.anularVenta(
      {
        id_venta: idVenta,
        id_barberia: barberiaAdmin.id_barberia,
        anulado_por: idUsuarioAdmin,
        motivo_anulacion: motivo,
      },
      connection
    );

    const actualizada = await ventasModel.buscarVentaPorIdYBarberia(
      idVenta,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearVenta(actualizada);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// GET /api/ventas/:id/comprobante — Reutiliza obtenerVentaPorId para estructurar el comprobante interno
async function obtenerComprobanteVenta(usuario, idParam) {
  const venta = await obtenerVentaPorId(usuario, idParam);
  const anulada = venta.estado === 'anulada';

  return {
    tipo_documento: 'comprobante_interno',
    barberia: venta.barberia,
    numero_venta: venta.id_venta,
    numero_comprobante: venta.numero_comprobante,
    fecha_hora: venta.fecha_venta,
    cliente: venta.cliente,
    empleado_responsable: venta.registrado_por,
    items: venta.detalles.map((d) => ({
      tipo: d.tipo_detalle,
      descripcion: d.descripcion,
      cantidad: d.cantidad,
      precio_unitario: d.precio_unitario,
      subtotal: d.subtotal,
      empleado: d.empleado,
    })),
    total_original: venta.total,
    total_pagado: anulada ? 0 : venta.total,
    metodo_pago: venta.metodo_pago,
    estado: venta.estado,
    anulada,
    leyenda_estado: anulada
      ? 'VENTA ANULADA - COMPROBANTE SIN EFECTO DE COBRO'
      : 'COMPROBANTE INTERNO DE VENTA',
    anulacion: venta.anulacion,
  };
}

module.exports = {
  registrarVenta,
  listarVentas,
  obtenerVentaPorId,
  obtenerComprobanteVenta,
  anularVenta,
};
