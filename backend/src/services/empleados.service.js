const pool = require('../config/db');
const authModel = require('../models/auth.model');
const barberiasModel = require('../models/barberias.model');
const empleadosModel = require('../models/empleados.model');
const horariosModel = require('../models/horarios.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { generarTokenSeguro, hashearToken } = require('../utils/token');
const { enviarCorreoActivacion } = require('./email.service');

const NOMBRE_ROL_EMPLEADO = 'Empleado';
const CAMPOS_PERMITIDOS_EMPLEADO = new Set([
  'nombres',
  'apellidos',
  'correo',
  'telefono',
]);
const CAMPOS_PERMITIDOS_CAMBIO_ESTADO = new Set([
  'estado',
  'id_empleado_reasignacion',
  'motivo',
]);

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

function validarIdEmpleado(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del empleado no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del empleado no es válido', 400);
  }

  return id;
}

// Obtiene la barbería asignada activamente al administrador autenticado
async function obtenerBarberiaDeAdmin(idUsuarioAdmin, connection = pool) {
  const vinculo = await barberiasModel.buscarBarberiaActivaPorUsuario(
    idUsuarioAdmin,
    connection
  );

  if (!vinculo) {
    throw crearError(
      'El administrador no tiene una barbería vinculada activamente',
      403
    );
  }

  return vinculo;
}

// Valida únicamente los campos existentes en usuarios para empleados
function validarDatosEmpleado(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del empleado son obligatorios', 400);
  }

  const camposNoPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_PERMITIDOS_EMPLEADO.has(campo)
  );
  if (camposNoPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${camposNoPermitidos.join(', ')}. Solo se permite nombres, apellidos, correo y telefono`,
      400
    );
  }

  const { nombres, apellidos, correo, telefono } = datos;

  if (typeof nombres !== 'string' || !nombres.trim()) {
    throw crearError('Los nombres son obligatorios', 400);
  }
  const nombresLimpios = nombres.trim();
  if (nombresLimpios.length > 80) {
    throw crearError('Los nombres no pueden superar 80 caracteres', 400);
  }

  if (typeof apellidos !== 'string' || !apellidos.trim()) {
    throw crearError('Los apellidos son obligatorios', 400);
  }
  const apellidosLimpios = apellidos.trim();
  if (apellidosLimpios.length > 80) {
    throw crearError('Los apellidos no pueden superar 80 caracteres', 400);
  }

  if (typeof correo !== 'string' || !correo.trim()) {
    throw crearError('El correo electrónico es obligatorio', 400);
  }
  const correoLimpio = correo.trim().toLowerCase();
  const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (correoLimpio.length > 150 || !regexCorreo.test(correoLimpio)) {
    throw crearError(
      'Debe ingresar un correo electrónico válido (máximo 150 caracteres)',
      400
    );
  }

  if (typeof telefono !== 'string' || !telefono.trim()) {
    throw crearError('El teléfono es obligatorio', 400);
  }
  const telefonoLimpio = telefono.trim();
  if (telefonoLimpio.length > 20) {
    throw crearError('El teléfono no puede superar 20 caracteres', 400);
  }

  return {
    nombres: nombresLimpios,
    apellidos: apellidosLimpios,
    correo: correoLimpio,
    telefono: telefonoLimpio,
  };
}

// Formatea la salida del empleado sin exponer password_hash ni datos internos innecesarios
function formatearEmpleado(fila) {
  return {
    id_empleado: fila.id_empleado,
    id_usuario_barberia: fila.id_usuario_barberia,
    id_barberia: fila.id_barberia,
    estado: fila.empleado_estado,
    fecha_inicio: fila.fecha_inicio,
    fecha_finalizacion: fila.fecha_finalizacion,
    vinculo_estado: fila.vinculo_estado,
    es_principal: fila.es_principal,
    usuario: {
      id_usuario: fila.id_usuario,
      id_rol: fila.id_rol,
      rol: fila.rol,
      nombres: fila.nombres,
      apellidos: fila.apellidos,
      correo: fila.correo,
      telefono: fila.telefono,
      estado: fila.usuario_estado,
      correo_verificado: fila.correo_verificado,
    },
  };
}

// Registra un empleado pendiente de activación con el rol Empleado (personal/barbero)
async function registrarEmpleado(idUsuarioAdmin, datos) {
  const datosValidados = validarDatosEmpleado(datos);

  let empleadoCreado = null;
  let datosCorreo = null;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    const correoExistente = await authModel.buscarUsuarioPorCorreo(
      datosValidados.correo,
      connection
    );
    if (correoExistente) {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    const rolEmpleado = await barberiasModel.buscarRolPorNombre(
      NOMBRE_ROL_EMPLEADO,
      connection
    );
    if (!rolEmpleado) {
      throw crearError(
        `No se encontró el rol "${NOMBRE_ROL_EMPLEADO}" en el sistema`,
        500
      );
    }

    // Reutiliza la creación de usuario pendiente sin contraseña (estado = 0, correo_verificado = 0)
    const usuario = await authModel.crearUsuarioCliente(
      {
        id_rol: rolEmpleado.id_rol,
        nombres: datosValidados.nombres,
        apellidos: datosValidados.apellidos,
        correo: datosValidados.correo,
        password_hash: null,
        telefono: datosValidados.telefono,
      },
      connection
    );

    const idUsuarioBarberia = await empleadosModel.crearVinculoEmpleado(
      {
        id_usuario: usuario.id_usuario,
        id_barberia: barberiaAdmin.id_barberia,
      },
      connection
    );

    const idEmpleado = await empleadosModel.crearEmpleado(idUsuarioBarberia, connection);

    // Reutiliza la generación y almacenamiento SHA-256 de token de activación (1 hora)
    const tokenPlano = generarTokenSeguro();
    const tokenHash = hashearToken(tokenPlano);
    await authModel.crearTokenTemporal(
      usuario.id_usuario,
      tokenHash,
      'activacion',
      connection
    );

    const fila = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();

    datosCorreo = {
      para: usuario.correo,
      nombres: usuario.nombres,
      token: tokenPlano,
    };
    empleadoCreado = formatearEmpleado(fila);
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    throw error;
  } finally {
    connection.release();
  }

  try {
    await enviarCorreoActivacion(datosCorreo);
  } catch (error) {
    console.error('Error al procesar el correo de activación:', error.message);
  }

  return empleadoCreado;
}

// Lista y busca empleados pertenecientes a la barbería del administrador
async function listarEmpleados(idUsuarioAdmin, { buscar, estado } = {}) {
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  let buscarLimpio = null;
  if (typeof buscar === 'string' && buscar.trim()) {
    buscarLimpio = buscar.trim();
  }

  let estadoLimpio = null;
  if (estado !== undefined && estado !== null && estado !== '') {
    if (estado !== '0' && estado !== '1') {
      throw crearError('El filtro estado debe ser 0 o 1', 400);
    }
    estadoLimpio = Number(estado);
  }

  const filas = await empleadosModel.listarEmpleadosPorBarberia(
    barberiaAdmin.id_barberia,
    { buscar: buscarLimpio, estado: estadoLimpio }
  );

  return {
    barberia: {
      id_barberia: barberiaAdmin.id_barberia,
      nombre: barberiaAdmin.nombre,
    },
    empleados: filas.map(formatearEmpleado),
  };
}

// Consulta un empleado perteneciente a la barbería del administrador
async function obtenerEmpleadoPorId(idUsuarioAdmin, idParam) {
  const idEmpleado = validarIdEmpleado(idParam);
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  const fila = await empleadosModel.buscarEmpleadoPorIdYBarberia(
    idEmpleado,
    barberiaAdmin.id_barberia
  );
  if (!fila) {
    throw crearError('Empleado no encontrado en esta barbería', 404);
  }

  return formatearEmpleado(fila);
}

// Actualiza los datos básicos de un empleado de la barbería del administrador
async function actualizarEmpleado(idUsuarioAdmin, idParam, datos) {
  const idEmpleado = validarIdEmpleado(idParam);
  const datosValidados = validarDatosEmpleado(datos);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    const existente = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Empleado no encontrado en esta barbería', 404);
    }

    const correoEnUso = await empleadosModel.buscarCorreoEnOtroUsuario(
      datosValidados.correo,
      existente.id_usuario,
      connection
    );
    if (correoEnUso) {
      throw crearError('Ya existe otra cuenta registrada con ese correo electrónico', 409);
    }

    await empleadosModel.actualizarDatosUsuarioEmpleado(
      existente.id_usuario,
      datosValidados,
      connection
    );

    const filaActualizada = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();
    return formatearEmpleado(filaActualizada);
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError('Ya existe otra cuenta registrada con ese correo electrónico', 409);
    }

    throw error;
  } finally {
    connection.release();
  }
}

function validarDatosCambioEstado(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos para cambiar el estado son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_PERMITIDOS_CAMBIO_ESTADO.has(campo)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite estado, id_empleado_reasignacion y motivo`,
      400
    );
  }

  const { estado, id_empleado_reasignacion, motivo } = datos;
  if (estado !== 0 && estado !== 1) {
    throw crearError('El estado debe ser 1 (activo) o 0 (desactivado)', 400);
  }

  let idDestino = null;
  if (id_empleado_reasignacion !== undefined && id_empleado_reasignacion !== null) {
    if (
      typeof id_empleado_reasignacion !== 'number' ||
      !Number.isSafeInteger(id_empleado_reasignacion) ||
      id_empleado_reasignacion <= 0
    ) {
      throw crearError(
        'El id_empleado_reasignacion debe ser un número entero positivo',
        400
      );
    }
    idDestino = id_empleado_reasignacion;
  }

  let motivoLimpio = null;
  if (motivo !== undefined && motivo !== null) {
    if (typeof motivo !== 'string') {
      throw crearError('El motivo debe ser un texto válido', 400);
    }
    const texto = motivo.trim();
    if (texto.length > 255) {
      throw crearError('El motivo no puede superar 255 caracteres', 400);
    }
    motivoLimpio = texto || null;
  }

  return {
    estado,
    id_empleado_reasignacion: idDestino,
    motivo: motivoLimpio,
  };
}

// Verifica que el empleado destino tenga horario laboral y no presente choques con citas o bloqueos
async function validarDisponibilidadDestinoReasignacion(
  idEmpleadoDestino,
  citasAReasignar,
  connection
) {
  const {
    NOMBRES_DIAS,
    formatearHoraVisible,
    estaCitaCubiertaPorHorarios,
  } = require('./horarios.service');

  const [horariosDestino, citasDestino, bloqueosDestino] = await Promise.all([
    horariosModel.listarHorariosPorEmpleado(idEmpleadoDestino, connection, true),
    horariosModel.listarCitasActivasPorEmpleado(idEmpleadoDestino, connection),
    horariosModel.listarBloqueosActivosPorEmpleado(idEmpleadoDestino, connection),
  ]);

  for (const cita of citasAReasignar) {
    if (!estaCitaCubiertaPorHorarios(cita, horariosDestino)) {
      throw crearError(
        `El empleado destino no tiene horario laboral activo que cubra la cita #${cita.id_cita} (${NOMBRES_DIAS[cita.dia_semana_inicio]} ${cita.fecha_inicio} de ${formatearHoraVisible(cita.hora_inicio)} a ${formatearHoraVisible(cita.hora_fin)})`,
        409
      );
    }

    const conflictoCita = citasDestino.find(
      (otra) =>
        cita.fecha_hora_inicio < otra.fecha_hora_fin &&
        cita.fecha_hora_fin > otra.fecha_hora_inicio
    );
    if (conflictoCita) {
      throw crearError(
        `Conflicto de horario al reasignar la cita #${cita.id_cita} (${cita.fecha_inicio} ${formatearHoraVisible(cita.hora_inicio)}-${formatearHoraVisible(cita.hora_fin)}): el empleado destino ya tiene la cita activa #${conflictoCita.id_cita}`,
        409
      );
    }

    const conflictoBloqueo = bloqueosDestino.find(
      (bloqueo) =>
        cita.fecha_hora_inicio < bloqueo.fecha_hora_fin &&
        cita.fecha_hora_fin > bloqueo.fecha_hora_inicio
    );
    if (conflictoBloqueo) {
      throw crearError(
        `Conflicto de disponibilidad al reasignar la cita #${cita.id_cita}: el empleado destino tiene un bloqueo de horario activo (${conflictoBloqueo.motivo})`,
        409
      );
    }
  }
}

// PATCH /api/empleados/:id/estado — Desactiva (con reasignación transaccional si aplica) o reactiva
async function cambiarEstadoEmpleado(idUsuarioAdmin, idParam, datos) {
  const idEmpleado = validarIdEmpleado(idParam);
  const { estado, id_empleado_reasignacion, motivo } =
    validarDatosCambioEstado(datos);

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

    let citasReasignadas = 0;

    if (estado === 0) {
      if (Number(empleado.empleado_estado) === 0) {
        throw crearError('El empleado ya se encuentra desactivado', 409);
      }

      const citasActivas = await horariosModel.listarCitasActivasPorEmpleado(
        idEmpleado,
        connection
      );

      if (citasActivas.length > 0) {
        if (!id_empleado_reasignacion) {
          throw crearError(
            `El empleado tiene ${citasActivas.length} cita(s) activa(s) sin resolver. Debe indicar id_empleado_reasignacion para reasignarlas a otro empleado activo y disponible antes de desactivarlo`,
            409
          );
        }

        if (id_empleado_reasignacion === idEmpleado) {
          throw crearError(
            'No puede reasignar las citas activas al mismo empleado que se está desactivando',
            400
          );
        }

        const destino = await empleadosModel.buscarEmpleadoPorIdYBarberia(
          id_empleado_reasignacion,
          barberiaAdmin.id_barberia,
          connection,
          true
        );
        if (!destino) {
          throw crearError(
            'El empleado destino para reasignación no existe en esta barbería',
            404
          );
        }

        if (
          Number(destino.empleado_estado) !== 1 ||
          destino.vinculo_estado !== 'activa' ||
          Number(destino.usuario_estado) !== 1
        ) {
          throw crearError(
            'El empleado destino debe estar activo y vinculado en esta barbería',
            409
          );
        }

        await validarDisponibilidadDestinoReasignacion(
          destino.id_empleado,
          citasActivas,
          connection
        );

        citasReasignadas = await empleadosModel.reasignarCitasActivas(
          idEmpleado,
          destino.id_empleado,
          idUsuarioAdmin,
          connection
        );
      }

      await empleadosModel.desactivarEmpleado(
        {
          id_empleado: idEmpleado,
          id_usuario_barberia: empleado.id_usuario_barberia,
          id_usuario: empleado.id_usuario,
          motivo: motivo || 'Desactivado por el administrador',
        },
        connection
      );
    } else {
      if (
        Number(empleado.empleado_estado) === 1 &&
        empleado.vinculo_estado === 'activa'
      ) {
        throw crearError('El empleado ya se encuentra activo', 409);
      }

      await empleadosModel.reactivarEmpleado(
        {
          id_empleado: idEmpleado,
          id_usuario_barberia: empleado.id_usuario_barberia,
          id_usuario: empleado.id_usuario,
          correo_verificado: empleado.correo_verificado,
        },
        connection
      );
    }

    const filaActualizada = await empleadosModel.buscarEmpleadoPorIdYBarberia(
      idEmpleado,
      barberiaAdmin.id_barberia,
      connection
    );

    await connection.commit();

    return {
      empleado: formatearEmpleado(filaActualizada),
      citas_reasignadas: citasReasignadas,
      id_empleado_reasignacion: citasReasignadas > 0 ? id_empleado_reasignacion : null,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError(
        'El usuario ya tiene una vinculación activa en otra barbería',
        409
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  crearError,
  validarIdEmpleado,
  obtenerBarberiaDeAdmin,
  registrarEmpleado,
  listarEmpleados,
  obtenerEmpleadoPorId,
  actualizarEmpleado,
  cambiarEstadoEmpleado,
};
