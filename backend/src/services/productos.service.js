const pool = require('../config/db');
const empleadosModel = require('../models/empleados.model');
const productosModel = require('../models/productos.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');

const TIPOS_PRODUCTO_VALIDOS = new Set(['interno', 'venta', 'mixto']);

const CAMPOS_PERMITIDOS_CREACION = new Set([
  'nombre',
  'descripcion',
  'imagen_url',
  'tipo_producto',
  'unidad_medida',
  'precio_compra',
  'precio_venta',
  'stock_actual',
  'stock_minimo',
  'estado',
]);

const CAMPOS_PERMITIDOS_EDICION = new Set([
  'nombre',
  'descripcion',
  'imagen_url',
  'tipo_producto',
  'unidad_medida',
  'precio_compra',
  'precio_venta',
  'stock_minimo',
  'estado',
]);

const CAMPOS_PERMITIDOS_ESTADO = new Set(['estado']);

function validarIdProducto(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del producto no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del producto no es válido', 400);
  }

  return id;
}

function validarEstado(estado) {
  if (estado !== 0 && estado !== 1) {
    throw crearError('El estado debe ser 1 (activo) o 0 (inactivo)', 400);
  }
  return estado;
}

function validarNumeroNoNegativo(valor, nombreCampo, maxDecimales) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) {
    throw crearError(
      `${nombreCampo} debe ser un número mayor o igual que cero`,
      400
    );
  }

  const factor = 10 ** maxDecimales;
  if (Math.abs(valor * factor - Math.round(valor * factor)) > 1e-6) {
    throw crearError(
      `${nombreCampo} solo puede tener hasta ${maxDecimales} decimales`,
      400
    );
  }

  return Math.round(valor * factor) / factor;
}

function validarImagenUrl(valor) {
  if (valor === undefined || valor === null) {
    return null;
  }

  if (typeof valor !== 'string') {
    throw crearError('La imagen_url debe ser un texto válido', 400);
  }

  const texto = valor.trim();
  if (!texto) {
    return null;
  }

  if (texto.length > 500) {
    throw crearError('La imagen_url no puede superar 500 caracteres', 400);
  }

  if (!/^https?:\/\/\S+$/i.test(texto)) {
    throw crearError(
      'La imagen_url debe ser una URL válida que inicie con http:// o https://',
      400
    );
  }

  return texto;
}

function validarDatosProducto(datos, { esCreacion, estadoPorDefecto = 1 }) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del producto son obligatorios', 400);
  }

  const permitidos = esCreacion
    ? CAMPOS_PERMITIDOS_CREACION
    : CAMPOS_PERMITIDOS_EDICION;

  const noPermitidos = Object.keys(datos).filter((c) => !permitidos.has(c));
  if (noPermitidos.length > 0) {
    if (!esCreacion && noPermitidos.includes('stock_actual')) {
      throw crearError(
        'No se puede modificar stock_actual directamente desde edición; las existencias se ajustarán mediante movimientos de inventario',
        400
      );
    }
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}`,
      400
    );
  }

  if (typeof datos.nombre !== 'string' || !datos.nombre.trim()) {
    throw crearError('El nombre del producto es obligatorio', 400);
  }
  const nombre = datos.nombre.trim();
  if (nombre.length > 120) {
    throw crearError('El nombre del producto no puede superar 120 caracteres', 400);
  }

  let descripcion = null;
  if (datos.descripcion !== undefined && datos.descripcion !== null) {
    if (typeof datos.descripcion !== 'string') {
      throw crearError('La descripción debe ser un texto válido', 400);
    }
    const texto = datos.descripcion.trim();
    if (texto.length > 255) {
      throw crearError('La descripción no puede superar 255 caracteres', 400);
    }
    descripcion = texto || null;
  }

  const imagen_url = validarImagenUrl(datos.imagen_url);

  if (
    typeof datos.tipo_producto !== 'string' ||
    !TIPOS_PRODUCTO_VALIDOS.has(datos.tipo_producto.trim().toLowerCase())
  ) {
    throw crearError(
      'El tipo_producto debe ser interno, venta o mixto',
      400
    );
  }
  const tipo_producto = datos.tipo_producto.trim().toLowerCase();

  if (typeof datos.unidad_medida !== 'string' || !datos.unidad_medida.trim()) {
    throw crearError('La unidad_medida es obligatoria', 400);
  }
  const unidad_medida = datos.unidad_medida.trim();
  if (unidad_medida.length > 30) {
    throw crearError(
      'La unidad_medida no puede superar 30 caracteres',
      400
    );
  }

  const precio_compra = validarNumeroNoNegativo(
    datos.precio_compra,
    'precio_compra',
    2
  );

  let precio_venta = null;
  if (datos.precio_venta !== undefined && datos.precio_venta !== null) {
    precio_venta = validarNumeroNoNegativo(
      datos.precio_venta,
      'precio_venta',
      2
    );
  } else if (tipo_producto === 'venta' || tipo_producto === 'mixto') {
    throw crearError(
      'El precio_venta es obligatorio para productos de tipo venta o mixto',
      400
    );
  }

  const stock_minimo = validarNumeroNoNegativo(
    datos.stock_minimo,
    'stock_minimo',
    3
  );

  const estado =
    datos.estado === undefined
      ? estadoPorDefecto
      : validarEstado(datos.estado);

  const resultado = {
    nombre,
    descripcion,
    imagen_url,
    tipo_producto,
    unidad_medida,
    precio_compra,
    precio_venta,
    stock_minimo,
    estado,
  };

  if (esCreacion) {
    resultado.stock_actual = validarNumeroNoNegativo(
      datos.stock_actual,
      'stock_actual',
      3
    );
  }

  return resultado;
}

function formatearProducto(fila) {
  const stockActual = Number(fila.stock_actual);
  const stockMinimo = Number(fila.stock_minimo);
  return {
    id_producto: fila.id_producto,
    id_barberia: fila.id_barberia,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    imagen_url: fila.imagen_url,
    tipo_producto: fila.tipo_producto,
    unidad_medida: fila.unidad_medida,
    precio_compra: Number(fila.precio_compra),
    precio_venta: fila.precio_venta !== null ? Number(fila.precio_venta) : null,
    stock_actual: stockActual,
    stock_minimo: stockMinimo,
    alerta_stock_bajo: stockActual <= stockMinimo,
    estado: fila.estado,
    fecha_creacion: fila.fecha_creacion,
  };
}

// Resuelve la barbería para Administrador o Empleado (los clientes no tienen acceso al inventario)
async function resolverContextoBarberiaInventario(usuario) {
  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    return {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
    };
  }

  if (usuario.rol === 'Empleado') {
    const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!empleado) {
      throw crearError(
        'No se encontró un perfil de empleado activo vinculado a una barbería',
        403
      );
    }
    return {
      id_barberia: empleado.id_barberia,
      nombre: empleado.barberia_nombre,
    };
  }

  throw crearError('No tiene permisos para acceder al inventario', 403);
}

// GET /api/productos (Administrador y Empleado)
async function listarProductos(
  usuario,
  { buscar, tipo_producto, estado, stock_bajo } = {}
) {
  const contexto = await resolverContextoBarberiaInventario(usuario);

  const buscarLimpio =
    typeof buscar === 'string' && buscar.trim() ? buscar.trim() : null;

  let tipoLimpio = null;
  if (tipo_producto !== undefined && tipo_producto !== null && tipo_producto !== '') {
    if (
      typeof tipo_producto !== 'string' ||
      !TIPOS_PRODUCTO_VALIDOS.has(tipo_producto.trim().toLowerCase())
    ) {
      throw crearError(
        'El filtro tipo_producto debe ser interno, venta o mixto',
        400
      );
    }
    tipoLimpio = tipo_producto.trim().toLowerCase();
  }

  let estadoFiltro = null;
  if (estado !== undefined && estado !== null && estado !== '') {
    if (estado !== '0' && estado !== '1') {
      throw crearError('El filtro estado debe ser 0 o 1', 400);
    }
    estadoFiltro = Number(estado);
  }

  let soloStockBajo = false;
  if (stock_bajo !== undefined && stock_bajo !== null && stock_bajo !== '') {
    if (stock_bajo !== '0' && stock_bajo !== '1') {
      throw crearError('El filtro stock_bajo debe ser 0 o 1', 400);
    }
    soloStockBajo = stock_bajo === '1';
  }

  const filas = await productosModel.listarProductosPorBarberia(
    contexto.id_barberia,
    {
      buscar: buscarLimpio,
      tipo_producto: tipoLimpio,
      estado: estadoFiltro,
      soloStockBajo,
    }
  );

  const productos = filas.map(formatearProducto);
  const alertas_stock_bajo = productos.filter((p) => p.alerta_stock_bajo).length;

  return {
    barberia: {
      id_barberia: contexto.id_barberia,
      nombre: contexto.nombre,
    },
    alertas_stock_bajo,
    productos,
  };
}

// GET /api/productos/:id (Administrador y Empleado)
async function obtenerProductoPorId(usuario, idParam) {
  const idProducto = validarIdProducto(idParam);
  const contexto = await resolverContextoBarberiaInventario(usuario);

  const fila = await productosModel.buscarProductoPorIdYBarberia(
    idProducto,
    contexto.id_barberia
  );
  if (!fila) {
    throw crearError('Producto no encontrado en esta barbería', 404);
  }

  return formatearProducto(fila);
}

// POST /api/productos (solo Administrador con barbería operativa)
async function registrarProducto(idUsuarioAdmin, datos) {
  const datosValidados = validarDatosProducto(datos, {
    esCreacion: true,
    estadoPorDefecto: 1,
  });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const duplicado = await productosModel.buscarNombreDuplicado(
      barberiaAdmin.id_barberia,
      datosValidados.nombre,
      null,
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya existe un producto con ese nombre en esta barbería',
        409
      );
    }

    const idProducto = await productosModel.crearProducto(
      { id_barberia: barberiaAdmin.id_barberia, ...datosValidados },
      connection
    );

    const fila = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearProducto(fila);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// PUT /api/productos/:id (solo Administrador con barbería operativa)
async function actualizarProducto(idUsuarioAdmin, idParam, datos) {
  const idProducto = validarIdProducto(idParam);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const existente = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Producto no encontrado en esta barbería', 404);
    }

    const datosValidados = validarDatosProducto(datos, {
      esCreacion: false,
      estadoPorDefecto: existente.estado,
    });

    const duplicado = await productosModel.buscarNombreDuplicado(
      barberiaAdmin.id_barberia,
      datosValidados.nombre,
      idProducto,
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya existe otro producto con ese nombre en esta barbería',
        409
      );
    }

    await productosModel.actualizarProducto(
      idProducto,
      barberiaAdmin.id_barberia,
      datosValidados,
      connection
    );

    const filaActualizada = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearProducto(filaActualizada);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// PATCH /api/productos/:id/estado (solo Administrador con barbería operativa)
async function cambiarEstadoProducto(idUsuarioAdmin, idParam, datos) {
  const idProducto = validarIdProducto(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos para cambiar el estado son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (c) => !CAMPOS_PERMITIDOS_ESTADO.has(c)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite estado`,
      400
    );
  }

  const nuevoEstado = validarEstado(datos.estado);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const existente = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Producto no encontrado en esta barbería', 404);
    }

    if (Number(existente.estado) === nuevoEstado) {
      throw crearError(
        nuevoEstado === 1
          ? 'El producto ya se encuentra activo'
          : 'El producto ya se encuentra desactivado',
        409
      );
    }

    await productosModel.actualizarEstadoProducto(
      idProducto,
      barberiaAdmin.id_barberia,
      nuevoEstado,
      connection
    );

    const filaActualizada = await productosModel.buscarProductoPorIdYBarberia(
      idProducto,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearProducto(filaActualizada);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Helper reutilizable para el módulo de ventas (M7): bloquea productos desactivados o solo internos
async function obtenerProductosActivosParaVenta(
  idBarberia,
  idsProductos,
  connection = pool
) {
  if (!Array.isArray(idsProductos) || idsProductos.length === 0) {
    throw crearError('Debe indicar al menos un producto', 400);
  }

  const idsUnicos = [...new Set(idsProductos)];
  const filas = await productosModel.buscarProductosPorIdsYBarberia(
    idBarberia,
    idsUnicos,
    connection
  );

  if (filas.length !== idsUnicos.length) {
    throw crearError(
      'Uno o más productos no pertenecen a esta barbería',
      404
    );
  }

  const inactivo = filas.find((p) => Number(p.estado) !== 1);
  if (inactivo) {
    throw crearError(
      `El producto "${inactivo.nombre}" se encuentra desactivado y no puede utilizarse en nuevas ventas`,
      409
    );
  }

  const soloInterno = filas.find((p) => p.tipo_producto === 'interno');
  if (soloInterno) {
    throw crearError(
      `El producto "${soloInterno.nombre}" es de consumo interno y no está habilitado para la venta`,
      409
    );
  }

  return filas.map(formatearProducto);
}

module.exports = {
  listarProductos,
  obtenerProductoPorId,
  registrarProducto,
  actualizarProducto,
  cambiarEstadoProducto,
  obtenerProductosActivosParaVenta,
};
