const pool = require('../config/db');
const empleadosModel = require('../models/empleados.model');
const citasModel = require('../models/citas.model');
const bloqueosModel = require('../models/bloqueos.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const {
  crearError,
  validarIdEmpleado,
  obtenerBarberiaDeAdmin,
} = require('./empleados.service');
const {
  validarFecha,
  validarHoraInicio,
  segundosADateTime,
  obtenerAhoraBogota,
} = require('./citas.service');
const { validarFiltrosHistorial } = require('./historial.service');

const CAMPOS_PERMITIDOS_BLOQUEO = new Set([
  'fecha',
  'hora_inicio',
  'hora_fin',
  'motivo',
]);

function validarIdBloqueo(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del bloqueo no es válido', 400);
  }
  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del bloqueo no es válido', 400);
  }
  return id;
}

function formatearBloqueo(fila) {
  return {
    id_bloqueo: fila.id_bloqueo,
    id_empleado: fila.id_empleado,
    fecha: fila.fecha,
    hora_inicio: fila.hora_inicio,
    hora_fin: fila.hora_fin,
    fecha_hora_inicio: fila.fecha_hora_inicio,
    fecha_hora_fin: fila.fecha_hora_fin,
    motivo: fila.motivo,
    estado: fila.estado,
    registrado_por: {
      id_usuario: fila.registrado_por,
      nombre: fila.registrado_por_nombre,
    },
  };
}

function validarDatosBloqueo(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del bloqueo son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (c) => !CAMPOS_PERMITIDOS_BLOQUEO.has(c)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite fecha, hora_inicio, hora_fin y motivo`,
      400
    );
  }

  const { fecha } = validarFecha(datos.fecha);
  const { segundos: inicioSeg } = validarHoraInicio(datos.hora_inicio, false);
  const { segundos: finSeg } = validarHoraInicio(datos.hora_fin, false);

  if (finSeg <= inicioSeg) {
    throw crearError('La hora_fin debe ser posterior a la hora_inicio', 400);
  }

  const ahora = obtenerAhoraBogota();
  if (fecha < ahora.fecha || (fecha === ahora.fecha && finSeg <= ahora.segundosDia)) {
    throw crearError(
      'No se puede registrar un bloqueo en una fecha u horario que ya pasó',
      400
    );
  }

  if (typeof datos.motivo !== 'string' || !datos.motivo.trim()) {
    throw crearError('El motivo del bloqueo es obligatorio', 400);
  }
  const motivo = datos.motivo.trim();
  if (motivo.length > 255) {
    throw crearError('El motivo no puede superar 255 caracteres', 400);
  }

  return {
    fecha_hora_inicio: segundosADateTime(fecha, inicioSeg),
    fecha_hora_fin: segundosADateTime(fecha, finSeg),
    motivo,
  };
}

function parsearFiltrosBloqueos(query = {}) {
  const { fechaDesde, fechaHasta } = validarFiltrosHistorial({
    fecha_desde: query.fecha_desde || query.fecha,
    fecha_hasta: query.fecha_hasta || query.fecha,
  });

  let estado = null;
  if (query.estado !== undefined && query.estado !== null && query.estado !== '') {
    if (query.estado !== '0' && query.estado !== '1') {
      throw crearError('El filtro estado debe ser 0 o 1', 400);
    }
    estado = Number(query.estado);
  }

  return { estado, fechaDesde, fechaHasta };
}

// POST /api/empleados/:id/bloqueos (solo Administrador con suscripción vigente)
async function crearBloqueoEmpleado(idUsuarioAdmin, idEmpleadoParam, datos) {
  const idEmpleado = validarIdEmpleado(idEmpleadoParam);
  const validado = validarDatosBloqueo(datos);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const empleado = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!empleado) {
      throw crearError('Empleado no encontrado en esta barbería', 404);
    }

    // Serializa solicitudes simultáneas sobre el mismo empleado
    await citasModel.bloquearEmpleadosPorIds([idEmpleado], connection);

    const citaAfectada = await bloqueosModel.buscarCitaActivaSuperpuesta(
      idEmpleado,
      validado.fecha_hora_inicio,
      validado.fecha_hora_fin,
      connection
    );
    if (citaAfectada) {
      throw crearError(
        `No se puede registrar el bloqueo porque afecta la cita activa #${citaAfectada.id_cita} (${citaAfectada.fecha_hora_inicio} - ${citaAfectada.fecha_hora_fin}, estado: ${citaAfectada.estado}). Resuélvala antes de crear el bloqueo`,
        409
      );
    }

    const bloqueoSuperpuesto = await bloqueosModel.buscarBloqueoSuperpuesto(
      idEmpleado,
      validado.fecha_hora_inicio,
      validado.fecha_hora_fin,
      connection
    );
    if (bloqueoSuperpuesto) {
      throw crearError(
        `El bloqueo se superpone con otro bloqueo activo (#${bloqueoSuperpuesto.id_bloqueo}: ${bloqueoSuperpuesto.fecha_hora_inicio} - ${bloqueoSuperpuesto.fecha_hora_fin})`,
        409
      );
    }

    const idBloqueo = await bloqueosModel.crearBloqueo(
      {
        id_empleado: idEmpleado,
        ...validado,
        registrado_por: idUsuarioAdmin,
      },
      connection
    );

    const creado = await bloqueosModel.buscarBloqueoPorIdYEmpleado(
      idBloqueo,
      idEmpleado,
      connection
    );

    await connection.commit();
    return formatearBloqueo(creado);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// GET /api/empleados/:id/bloqueos (solo Administrador de su barbería)
async function listarBloqueosEmpleadoAdmin(
  idUsuarioAdmin,
  idEmpleadoParam,
  query = {}
) {
  const idEmpleado = validarIdEmpleado(idEmpleadoParam);
  const filtros = parsearFiltrosBloqueos(query);
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  const empleado = await empleadosModel.buscarEmpleadoPorIdYBarberia(
    idEmpleado,
    barberiaAdmin.id_barberia
  );
  if (!empleado) {
    throw crearError('Empleado no encontrado en esta barbería', 404);
  }

  const filas = await bloqueosModel.listarBloqueosPorEmpleado(idEmpleado, filtros);
  return {
    empleado: {
      id_empleado: empleado.id_empleado,
      nombres: empleado.nombres,
      apellidos: empleado.apellidos,
    },
    bloqueos: filas.map(formatearBloqueo),
  };
}

// PATCH /api/empleados/:id/bloqueos/:idBloqueo/desactivar (solo Administrador)
async function desactivarBloqueoEmpleado(
  idUsuarioAdmin,
  idEmpleadoParam,
  idBloqueoParam
) {
  const idEmpleado = validarIdEmpleado(idEmpleadoParam);
  const idBloqueo = validarIdBloqueo(idBloqueoParam);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    const empleado = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!empleado) {
      throw crearError('Empleado no encontrado en esta barbería', 404);
    }

    const existente = await bloqueosModel.buscarBloqueoPorIdYEmpleado(
      idBloqueo,
      idEmpleado,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Bloqueo no encontrado para este empleado', 404);
    }

    if (Number(existente.estado) === 0) {
      throw crearError('El bloqueo ya se encuentra desactivado', 409);
    }

    await bloqueosModel.desactivarBloqueo(idBloqueo, idEmpleado, connection);

    const actualizado = await bloqueosModel.buscarBloqueoPorIdYEmpleado(
      idBloqueo,
      idEmpleado,
      connection
    );

    await connection.commit();
    return formatearBloqueo(actualizado);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// GET /api/empleados/mis-bloqueos (solo Empleado/Barbero autenticado)
async function listarMisBloqueos(idUsuarioEmpleado, query = {}) {
  const filtros = parsearFiltrosBloqueos(query);
  const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
    idUsuarioEmpleado
  );
  if (!empleado) {
    throw crearError(
      'No se encontró un perfil de empleado activo para este usuario',
      404
    );
  }

  const filas = await bloqueosModel.listarBloqueosPorEmpleado(
    empleado.id_empleado,
    filtros
  );
  return {
    empleado: {
      id_empleado: empleado.id_empleado,
      nombres: empleado.nombres,
      apellidos: empleado.apellidos,
    },
    bloqueos: filas.map(formatearBloqueo),
  };
}

module.exports = {
  crearBloqueoEmpleado,
  listarBloqueosEmpleadoAdmin,
  desactivarBloqueoEmpleado,
  listarMisBloqueos,
};
