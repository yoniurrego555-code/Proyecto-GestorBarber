const pool = require('../config/db');
const empleadosModel = require('../models/empleados.model');
const clientesModel = require('../models/clientes.model');
const serviciosModel = require('../models/servicios.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');

const CAMPOS_PERMITIDOS_SERVICIO = new Set([
  'nombre',
  'descripcion',
  'precio',
  'duracion',
  'estado',
]);
const CAMPOS_PERMITIDOS_ESTADO = new Set(['estado']);

function validarIdServicio(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del servicio no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del servicio no es válido', 400);
  }

  return id;
}

function validarEstado(estado) {
  if (estado !== 0 && estado !== 1) {
    throw crearError('El estado debe ser 1 (activo) o 0 (inactivo)', 400);
  }

  return estado;
}

function validarDatosServicio(datos, estadoPorDefecto = 1) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del servicio son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_PERMITIDOS_SERVICIO.has(campo)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite nombre, descripcion, precio, duracion y estado`,
      400
    );
  }

  const { nombre, descripcion, precio, duracion, estado } = datos;

  if (typeof nombre !== 'string' || !nombre.trim()) {
    throw crearError('El nombre del servicio es obligatorio', 400);
  }
  const nombreLimpio = nombre.trim();
  if (nombreLimpio.length > 100) {
    throw crearError(
      'El nombre del servicio no puede superar 100 caracteres',
      400
    );
  }

  let descripcionLimpia = null;
  if (descripcion !== undefined && descripcion !== null) {
    if (typeof descripcion !== 'string') {
      throw crearError('La descripción debe ser un texto válido', 400);
    }
    const texto = descripcion.trim();
    if (texto.length > 255) {
      throw crearError('La descripción no puede superar 255 caracteres', 400);
    }
    descripcionLimpia = texto || null;
  }

  if (typeof precio !== 'number' || !Number.isFinite(precio) || precio <= 0) {
    throw crearError('El precio debe ser un número mayor que cero', 400);
  }
  const precioNormalizado = Math.round(precio * 100) / 100;
  if (Math.abs(precio * 100 - Math.round(precio * 100)) > 1e-6) {
    throw crearError('El precio solo puede tener hasta 2 decimales', 400);
  }
  if (precioNormalizado > 9999999999.99) {
    throw crearError('El precio supera el límite permitido', 400);
  }

  if (
    typeof duracion !== 'number' ||
    !Number.isInteger(duracion) ||
    duracion <= 0
  ) {
    throw crearError(
      'La duración en minutos debe ser un número entero mayor que cero',
      400
    );
  }

  const estadoFinal =
    estado === undefined ? estadoPorDefecto : validarEstado(estado);

  return {
    nombre: nombreLimpio,
    descripcion: descripcionLimpia,
    precio: precioNormalizado,
    duracion,
    estado: estadoFinal,
  };
}

function formatearServicio(fila) {
  return {
    id_servicio: fila.id_servicio,
    id_barberia: fila.id_barberia,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    precio: Number(fila.precio),
    duracion: fila.duracion,
    estado: fila.estado,
    fecha_creacion: fila.fecha_creacion,
    fecha_actualizacion: fila.fecha_actualizacion,
  };
}

// Resuelve la barbería accesible según el rol del usuario autenticado
async function resolverContextoBarberia(usuario, connection = pool) {
  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
    return {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
      soloActivos: false,
    };
  }

  if (usuario.rol === 'Empleado') {
    const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario,
      connection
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
      soloActivos: false,
    };
  }

  if (usuario.rol === 'Cliente') {
    const barberia = await clientesModel.obtenerBarberiaVinculadaPorUsuarioId(
      usuario.id_usuario
    );
    if (!barberia) {
      throw crearError(
        'Debe estar vinculado activamente a una barbería para consultar sus servicios',
        403
      );
    }

    // Para agendar citas, la barbería debe estar activa y con suscripción vigente
    await validarBarberiaOperativa(barberia.id_barberia, connection);

    return {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
      soloActivos: true,
    };
  }

  throw crearError('No tiene permisos para consultar servicios', 403);
}

// GET /api/servicios (Administrador, Empleado y Cliente)
async function listarServicios(usuario, { buscar, estado } = {}) {
  const contexto = await resolverContextoBarberia(usuario);

  let buscarLimpio = null;
  if (typeof buscar === 'string' && buscar.trim()) {
    buscarLimpio = buscar.trim();
  }

  let estadoFiltro = null;
  if (estado !== undefined && estado !== null && estado !== '') {
    if (estado !== '0' && estado !== '1') {
      throw crearError('El filtro estado debe ser 0 o 1', 400);
    }
    estadoFiltro = Number(estado);
  }

  if (contexto.soloActivos) {
    if (estadoFiltro === 0) {
      throw crearError('El cliente solo puede consultar servicios activos', 403);
    }
    estadoFiltro = 1;
  }

  const filas = await serviciosModel.listarServiciosPorBarberia(
    contexto.id_barberia,
    { buscar: buscarLimpio, estado: estadoFiltro }
  );

  return {
    barberia: {
      id_barberia: contexto.id_barberia,
      nombre: contexto.nombre,
    },
    servicios: filas.map(formatearServicio),
  };
}

// GET /api/servicios/:id (Administrador, Empleado y Cliente)
async function obtenerServicioPorId(usuario, idParam) {
  const idServicio = validarIdServicio(idParam);
  const contexto = await resolverContextoBarberia(usuario);

  const fila = await serviciosModel.buscarServicioPorIdYBarberia(
    idServicio,
    contexto.id_barberia
  );
  if (!fila || (contexto.soloActivos && Number(fila.estado) !== 1)) {
    throw crearError('Servicio no encontrado en esta barbería', 404);
  }

  return formatearServicio(fila);
}

// POST /api/servicios (solo Administrador con barbería operativa)
async function registrarServicio(idUsuarioAdmin, datos) {
  const datosValidados = validarDatosServicio(datos, 1);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const duplicado = await serviciosModel.buscarNombreDuplicado(
      barberiaAdmin.id_barberia,
      datosValidados.nombre,
      null,
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya existe un servicio con ese nombre en esta barbería',
        409
      );
    }

    const idServicio = await serviciosModel.crearServicio(
      { id_barberia: barberiaAdmin.id_barberia, ...datosValidados },
      connection
    );

    const fila = await serviciosModel.buscarServicioPorIdYBarberia(
      idServicio,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearServicio(fila);
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError(
        'Ya existe un servicio con ese nombre en esta barbería',
        409
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}

// PUT /api/servicios/:id (solo Administrador con barbería operativa)
async function actualizarServicio(idUsuarioAdmin, idParam, datos) {
  const idServicio = validarIdServicio(idParam);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const existente = await serviciosModel.buscarServicioPorIdYBarberia(
      idServicio,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Servicio no encontrado en esta barbería', 404);
    }

    const datosValidados = validarDatosServicio(datos, existente.estado);

    const duplicado = await serviciosModel.buscarNombreDuplicado(
      barberiaAdmin.id_barberia,
      datosValidados.nombre,
      idServicio,
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya existe otro servicio con ese nombre en esta barbería',
        409
      );
    }

    await serviciosModel.actualizarServicio(
      idServicio,
      barberiaAdmin.id_barberia,
      datosValidados,
      connection
    );

    const filaActualizada = await serviciosModel.buscarServicioPorIdYBarberia(
      idServicio,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearServicio(filaActualizada);
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError(
        'Ya existe otro servicio con ese nombre en esta barbería',
        409
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}

// PATCH /api/servicios/:id/estado (solo Administrador con barbería operativa)
async function cambiarEstadoServicio(idUsuarioAdmin, idParam, datos) {
  const idServicio = validarIdServicio(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos para cambiar el estado son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_PERMITIDOS_ESTADO.has(campo)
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

    const existente = await serviciosModel.buscarServicioPorIdYBarberia(
      idServicio,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Servicio no encontrado en esta barbería', 404);
    }

    if (Number(existente.estado) === nuevoEstado) {
      throw crearError(
        nuevoEstado === 1
          ? 'El servicio ya se encuentra activo'
          : 'El servicio ya se encuentra desactivado',
        409
      );
    }

    await serviciosModel.actualizarEstadoServicio(
      idServicio,
      barberiaAdmin.id_barberia,
      nuevoEstado,
      connection
    );

    const filaActualizada = await serviciosModel.buscarServicioPorIdYBarberia(
      idServicio,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearServicio(filaActualizada);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Helper reutilizable para el módulo de citas (M6): impide usar servicios inactivos o de otra barbería
async function obtenerServiciosActivosParaCita(
  idBarberia,
  idsServicios,
  connection = pool
) {
  if (!Array.isArray(idsServicios) || idsServicios.length === 0) {
    throw crearError('Debe seleccionar al menos un servicio para la cita', 400);
  }

  const idsUnicos = [...new Set(idsServicios)];
  const filas = await serviciosModel.buscarServiciosPorIdsYBarberia(
    idBarberia,
    idsUnicos,
    connection
  );

  if (filas.length !== idsUnicos.length) {
    throw crearError(
      'Uno o más servicios seleccionados no pertenecen a esta barbería',
      404
    );
  }

  const inactivo = filas.find((s) => Number(s.estado) !== 1);
  if (inactivo) {
    throw crearError(
      `El servicio "${inactivo.nombre}" se encuentra desactivado y no puede utilizarse en nuevas citas`,
      409
    );
  }

  return filas.map(formatearServicio);
}

module.exports = {
  listarServicios,
  obtenerServicioPorId,
  registrarServicio,
  actualizarServicio,
  cambiarEstadoServicio,
  obtenerServiciosActivosParaCita,
};
