const pool = require('../config/db');
const empleadosModel = require('../models/empleados.model');
const horariosModel = require('../models/horarios.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const {
  crearError,
  validarIdEmpleado,
  obtenerBarberiaDeAdmin,
} = require('./empleados.service');

const NOMBRES_DIAS = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

const CAMPOS_PERMITIDOS_HORARIO = new Set([
  'dia_semana',
  'hora_inicio',
  'hora_fin',
  'estado',
]);

const CAMPOS_PERMITIDOS_ESTADO = new Set(['estado']);

function validarIdHorario(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del horario no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del horario no es válido', 400);
  }

  return id;
}

function validarCamposPermitidos(datos, camposPermitidos, mensajeLista) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del horario son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter((campo) => !camposPermitidos.has(campo));
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite ${mensajeLista}`,
      400
    );
  }
}

function validarDiaSemana(dia) {
  if (typeof dia !== 'number' || !Number.isInteger(dia) || dia < 1 || dia > 7) {
    throw crearError(
      'El día de la semana debe ser un número entero entre 1 (Lunes) y 7 (Domingo)',
      400
    );
  }

  return dia;
}

function validarEstado(estado) {
  if (estado !== 0 && estado !== 1) {
    throw crearError(
      'El estado debe ser 1 (activo/laboral) o 0 (descanso/inactivo)',
      400
    );
  }

  return estado;
}

// Valida formato HH:MM o HH:MM:SS y devuelve HH:MM:SS para almacenamiento exacto en MySQL
function validarYNormalizarHora(valor, nombreCampo) {
  if (typeof valor !== 'string') {
    throw crearError(`${nombreCampo} es obligatoria y debe tener formato HH:MM`, 400);
  }

  const texto = valor.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(texto);
  if (!match) {
    throw crearError(
      `${nombreCampo} debe tener un formato de hora válido de 24 horas (HH:MM o HH:MM:SS)`,
      400
    );
  }

  const segundos = match[3] || '00';
  return `${match[1]}:${match[2]}:${segundos}`;
}

function horaASegundos(horaStr) {
  const [h, m, s = '0'] = horaStr.split(':');
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function formatearHoraVisible(horaStr) {
  return horaStr.endsWith(':00') ? horaStr.slice(0, 5) : horaStr;
}

function validarDatosHorario(datos, estadoPorDefecto = 1) {
  validarCamposPermitidos(
    datos,
    CAMPOS_PERMITIDOS_HORARIO,
    'dia_semana, hora_inicio, hora_fin y estado'
  );

  const dia_semana = validarDiaSemana(datos.dia_semana);
  const hora_inicio = validarYNormalizarHora(datos.hora_inicio, 'La hora de entrada');
  const hora_fin = validarYNormalizarHora(datos.hora_fin, 'La hora de salida');

  if (horaASegundos(hora_fin) <= horaASegundos(hora_inicio)) {
    throw crearError('La hora de salida debe ser posterior a la hora de entrada', 400);
  }

  const estado =
    datos.estado === undefined ? estadoPorDefecto : validarEstado(datos.estado);

  return { dia_semana, hora_inicio, hora_fin, estado };
}

function formatearHorario(fila) {
  return {
    id_horario: fila.id_horario,
    id_empleado: fila.id_empleado,
    dia_semana: fila.dia_semana,
    nombre_dia: NOMBRES_DIAS[fila.dia_semana],
    hora_inicio: formatearHoraVisible(fila.hora_inicio),
    hora_fin: formatearHoraVisible(fila.hora_fin),
    estado: fila.estado,
    es_descanso: Number(fila.estado) === 0,
  };
}

// Construye la respuesta estándar de horarios semanales (compartida entre admin y barbero)
function construirRespuestaHorarios(empleado, filas) {
  const horarios = filas.map(formatearHorario);
  const resumen_semanal = [];
  const dias_descanso = [];

  for (let dia = 1; dia <= 7; dia += 1) {
    const turnosDia = horarios.filter((h) => h.dia_semana === dia);
    const turnos_activos = turnosDia.filter((h) => Number(h.estado) === 1);
    const turnos_inactivos = turnosDia.filter((h) => Number(h.estado) === 0);
    const es_descanso = turnos_activos.length === 0;

    if (es_descanso) {
      dias_descanso.push({
        dia_semana: dia,
        nombre_dia: NOMBRES_DIAS[dia],
      });
    }

    resumen_semanal.push({
      dia_semana: dia,
      nombre_dia: NOMBRES_DIAS[dia],
      es_descanso,
      turnos_activos,
      turnos_inactivos,
    });
  }

  return {
    empleado: {
      id_empleado: empleado.id_empleado,
      id_barberia: empleado.id_barberia,
      nombres: empleado.nombres,
      apellidos: empleado.apellidos,
    },
    horarios,
    dias_descanso,
    resumen_semanal,
  };
}

// Impide duplicados exactos y superposiciones con otros horarios activos del mismo día
function validarConflictosHorario(horariosExistentes, candidato, excluirIdHorario = null) {
  const candInicio = horaASegundos(candidato.hora_inicio);
  const candFin = horaASegundos(candidato.hora_fin);

  for (const existente of horariosExistentes) {
    if (excluirIdHorario !== null && existente.id_horario === excluirIdHorario) {
      continue;
    }

    if (existente.dia_semana !== candidato.dia_semana) {
      continue;
    }

    const exInicio = horaASegundos(existente.hora_inicio);
    const exFin = horaASegundos(existente.hora_fin);

    if (exInicio === candInicio && exFin === candFin) {
      throw crearError(
        `Ya existe un horario idéntico para el ${NOMBRES_DIAS[candidato.dia_semana]} (${formatearHoraVisible(candidato.hora_inicio)} - ${formatearHoraVisible(candidato.hora_fin)})`,
        409
      );
    }

    if (
      Number(candidato.estado) === 1 &&
      Number(existente.estado) === 1 &&
      candInicio < exFin &&
      candFin > exInicio
    ) {
      throw crearError(
        `El horario se superpone con otro turno activo el ${NOMBRES_DIAS[candidato.dia_semana]} (${formatearHoraVisible(existente.hora_inicio)} - ${formatearHoraVisible(existente.hora_fin)})`,
        409
      );
    }
  }
}

// Verifica si una cita de un solo día queda cubierta por al menos un turno activo
function estaCitaCubiertaPorHorarios(cita, horarios) {
  if (cita.fecha_inicio !== cita.fecha_fin) {
    return false;
  }

  const citaInicio = horaASegundos(cita.hora_inicio);
  const citaFin = horaASegundos(cita.hora_fin);

  return horarios.some((turno) => {
    if (Number(turno.estado) !== 1 || turno.dia_semana !== cita.dia_semana_inicio) {
      return false;
    }

    return (
      horaASegundos(turno.hora_inicio) <= citaInicio &&
      horaASegundos(turno.hora_fin) >= citaFin
    );
  });
}

// Impide modificar, desactivar o eliminar un horario si deja sin cobertura citas activas
async function validarImpactoCitasActivas(
  idEmpleado,
  diaAfectado,
  turnosActivosPropuestos,
  connection
) {
  const citasActivas = await horariosModel.listarCitasActivasPorEmpleado(
    idEmpleado,
    connection
  );

  const citasAfectadas = citasActivas.filter((cita) => {
    const tocaDiaAfectado =
      cita.dia_semana_inicio === diaAfectado || cita.dia_semana_fin === diaAfectado;
    if (!tocaDiaAfectado) {
      return false;
    }

    return !estaCitaCubiertaPorHorarios(cita, turnosActivosPropuestos);
  });

  if (citasAfectadas.length > 0) {
    const ejemplo = citasAfectadas[0];
    throw crearError(
      `No se puede modificar el horario del ${NOMBRES_DIAS[diaAfectado]} porque afecta ${citasAfectadas.length} cita(s) activa(s) sin resolver (ej. cita #${ejemplo.id_cita} el ${ejemplo.fecha_inicio} de ${formatearHoraVisible(ejemplo.hora_inicio)} a ${formatearHoraVisible(ejemplo.hora_fin)}, estado: ${ejemplo.estado})`,
      409
    );
  }
}

// Ejecuta una operación de escritura validando barbería operativa y pertenencia del empleado
async function ejecutarConEmpleadoDeAdmin(
  idUsuarioAdmin,
  idEmpleadoParam,
  operacion
) {
  const idEmpleado = validarIdEmpleado(idEmpleadoParam);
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

    const resultado = await operacion({ empleado, connection });
    await connection.commit();
    return resultado;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// POST /api/empleados/:id/horarios
async function crearHorarioEmpleado(idUsuarioAdmin, idEmpleadoParam, datos) {
  const datosValidados = validarDatosHorario(datos, 1);

  return ejecutarConEmpleadoDeAdmin(
    idUsuarioAdmin,
    idEmpleadoParam,
    async ({ empleado, connection }) => {
      const existentes = await horariosModel.listarHorariosPorEmpleado(
        empleado.id_empleado,
        connection,
        true
      );

      validarConflictosHorario(existentes, datosValidados);

      const idHorario = await horariosModel.crearHorario(
        { id_empleado: empleado.id_empleado, ...datosValidados },
        connection
      );

      const creado = await horariosModel.buscarHorarioPorIdYEmpleado(
        idHorario,
        empleado.id_empleado,
        connection
      );

      return formatearHorario(creado);
    }
  );
}

// GET /api/empleados/:id/horarios
async function listarHorariosEmpleadoAdmin(idUsuarioAdmin, idEmpleadoParam) {
  const idEmpleado = validarIdEmpleado(idEmpleadoParam);
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  const empleado = await empleadosModel.buscarEmpleadoPorIdYBarberia(
    idEmpleado,
    barberiaAdmin.id_barberia
  );
  if (!empleado) {
    throw crearError('Empleado no encontrado en esta barbería', 404);
  }

  const filas = await horariosModel.listarHorariosPorEmpleado(empleado.id_empleado);
  return construirRespuestaHorarios(empleado, filas);
}

// PUT /api/empleados/:id/horarios/:idHorario
async function actualizarHorarioEmpleado(
  idUsuarioAdmin,
  idEmpleadoParam,
  idHorarioParam,
  datos
) {
  const idHorario = validarIdHorario(idHorarioParam);

  return ejecutarConEmpleadoDeAdmin(
    idUsuarioAdmin,
    idEmpleadoParam,
    async ({ empleado, connection }) => {
      const existentes = await horariosModel.listarHorariosPorEmpleado(
        empleado.id_empleado,
        connection,
        true
      );
      const existente = existentes.find((h) => h.id_horario === idHorario);
      if (!existente) {
        throw crearError('Horario no encontrado para este empleado', 404);
      }

      const datosValidados = validarDatosHorario(datos, existente.estado);
      validarConflictosHorario(existentes, datosValidados, idHorario);

      if (Number(existente.estado) === 1) {
        const propuestos = existentes.map((h) =>
          h.id_horario === idHorario ? { ...h, ...datosValidados } : h
        );
        await validarImpactoCitasActivas(
          empleado.id_empleado,
          existente.dia_semana,
          propuestos,
          connection
        );
      }

      await horariosModel.actualizarHorario(
        idHorario,
        empleado.id_empleado,
        datosValidados,
        connection
      );

      const actualizado = await horariosModel.buscarHorarioPorIdYEmpleado(
        idHorario,
        empleado.id_empleado,
        connection
      );

      return formatearHorario(actualizado);
    }
  );
}

// PATCH /api/empleados/:id/horarios/:idHorario/estado
async function cambiarEstadoHorarioEmpleado(
  idUsuarioAdmin,
  idEmpleadoParam,
  idHorarioParam,
  datos
) {
  const idHorario = validarIdHorario(idHorarioParam);
  validarCamposPermitidos(datos, CAMPOS_PERMITIDOS_ESTADO, 'estado');
  const nuevoEstado = validarEstado(datos.estado);

  return ejecutarConEmpleadoDeAdmin(
    idUsuarioAdmin,
    idEmpleadoParam,
    async ({ empleado, connection }) => {
      const existentes = await horariosModel.listarHorariosPorEmpleado(
        empleado.id_empleado,
        connection,
        true
      );
      const existente = existentes.find((h) => h.id_horario === idHorario);
      if (!existente) {
        throw crearError('Horario no encontrado para este empleado', 404);
      }

      if (nuevoEstado === 1) {
        validarConflictosHorario(
          existentes,
          { ...existente, estado: 1 },
          idHorario
        );
      }

      if (Number(existente.estado) === 1 && nuevoEstado === 0) {
        const propuestos = existentes.map((h) =>
          h.id_horario === idHorario ? { ...h, estado: 0 } : h
        );
        await validarImpactoCitasActivas(
          empleado.id_empleado,
          existente.dia_semana,
          propuestos,
          connection
        );
      }

      await horariosModel.actualizarEstadoHorario(
        idHorario,
        empleado.id_empleado,
        nuevoEstado,
        connection
      );

      const actualizado = await horariosModel.buscarHorarioPorIdYEmpleado(
        idHorario,
        empleado.id_empleado,
        connection
      );

      return formatearHorario(actualizado);
    }
  );
}

// DELETE /api/empleados/:id/horarios/:idHorario
async function eliminarHorarioEmpleado(
  idUsuarioAdmin,
  idEmpleadoParam,
  idHorarioParam
) {
  const idHorario = validarIdHorario(idHorarioParam);

  return ejecutarConEmpleadoDeAdmin(
    idUsuarioAdmin,
    idEmpleadoParam,
    async ({ empleado, connection }) => {
      const existentes = await horariosModel.listarHorariosPorEmpleado(
        empleado.id_empleado,
        connection,
        true
      );
      const existente = existentes.find((h) => h.id_horario === idHorario);
      if (!existente) {
        throw crearError('Horario no encontrado para este empleado', 404);
      }

      if (Number(existente.estado) === 1) {
        const propuestos = existentes.filter((h) => h.id_horario !== idHorario);
        await validarImpactoCitasActivas(
          empleado.id_empleado,
          existente.dia_semana,
          propuestos,
          connection
        );
      }

      await horariosModel.eliminarHorario(
        idHorario,
        empleado.id_empleado,
        connection
      );

      return formatearHorario(existente);
    }
  );
}

// GET /api/empleados/mi-horario (solo barbero/empleado autenticado)
async function obtenerMiHorario(idUsuarioEmpleado) {
  const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
    idUsuarioEmpleado
  );
  if (!empleado) {
    throw crearError(
      'No se encontró un perfil de empleado activo para este usuario',
      404
    );
  }

  const filas = await horariosModel.listarHorariosPorEmpleado(empleado.id_empleado);
  return {
    barberia: {
      id_barberia: empleado.id_barberia,
      nombre: empleado.barberia_nombre,
    },
    ...construirRespuestaHorarios(empleado, filas),
  };
}

module.exports = {
  NOMBRES_DIAS,
  horaASegundos,
  formatearHoraVisible,
  estaCitaCubiertaPorHorarios,
  crearHorarioEmpleado,
  listarHorariosEmpleadoAdmin,
  actualizarHorarioEmpleado,
  cambiarEstadoHorarioEmpleado,
  eliminarHorarioEmpleado,
  obtenerMiHorario,
};
