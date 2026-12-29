const pool = require('../config/db');
const clientesModel = require('../models/clientes.model');
const empleadosModel = require('../models/empleados.model');
const citasModel = require('../models/citas.model');
const historialModel = require('../models/historial.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { crearError, obtenerBarberiaDeAdmin } = require('./empleados.service');
const { validarFiltrosHistorial } = require('./historial.service');
const { NOMBRES_DIAS, horaASegundos } = require('./horarios.service');
const { obtenerServiciosActivosParaCita } = require('./servicios.service');

const ZONA_HORARIA = 'America/Bogota';
const INTERVALO_SEGUNDOS = 15 * 60; // 15 minutos
const SEGUNDOS_POR_DIA = 24 * 60 * 60;

const CAMPOS_PERMITIDOS_CREACION = new Set([
  'fecha',
  'hora_inicio',
  'id_servicio',
  'id_hijo',
  'id_cliente',
  'id_empleado',
]);

// Obtiene la fecha (YYYY-MM-DD) y segundos transcurridos del día actual en America/Bogota
function obtenerAhoraBogota() {
  const formateador = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const partes = {};
  for (const parte of formateador.formatToParts(new Date())) {
    if (parte.type !== 'literal') {
      partes[parte.type] = parte.value;
    }
  }

  return {
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
    segundosDia:
      Number(partes.hour) * 3600 +
      Number(partes.minute) * 60 +
      Number(partes.second),
  };
}

function validarFecha(fechaParam) {
  if (typeof fechaParam !== 'string' || !fechaParam.trim()) {
    throw crearError('La fecha es obligatoria (formato YYYY-MM-DD)', 400);
  }

  const texto = fechaParam.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    throw crearError('La fecha debe tener formato YYYY-MM-DD', 400);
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
    throw crearError('La fecha indicada no es válida', 400);
  }

  // Convierte getUTCDay() (0=Domingo..6=Sábado) al estándar DER V5 (1=Lunes..7=Domingo)
  const dayUtc = fechaUtc.getUTCDay();
  const diaSemana = dayUtc === 0 ? 7 : dayUtc;

  return { fecha: texto, diaSemana };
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

function validarIdServicioQuery(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam.trim())) {
    throw crearError(
      'El id_servicio es obligatorio y debe ser un entero positivo',
      400
    );
  }

  const id = Number(idParam.trim());
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El id_servicio debe ser un entero positivo', 400);
  }

  return id;
}

function validarHoraInicio(horaParam, exigirIntervalo15) {
  if (typeof horaParam !== 'string' || !horaParam.trim()) {
    throw crearError(
      'La hora_inicio es obligatoria y debe tener formato HH:MM',
      400
    );
  }

  const texto = horaParam.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(texto);
  if (!match) {
    throw crearError(
      'La hora_inicio debe tener formato válido de 24 horas (HH:MM)',
      400
    );
  }

  const segundos = Number(match[1]) * 3600 + Number(match[2]) * 60;
  if (exigirIntervalo15 && segundos % INTERVALO_SEGUNDOS !== 0) {
    throw crearError(
      'La hora_inicio debe estar en intervalos de 15 minutos (ej. 09:00, 09:15, 09:30)',
      400
    );
  }

  return { horaInicio: texto, segundos };
}

function segundosAHora(segundos) {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function segundosADateTime(fecha, segundos) {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = segundos % 60;
  return `${fecha} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function agruparPorEmpleado(filas) {
  const mapa = new Map();
  for (const fila of filas) {
    if (!mapa.has(fila.id_empleado)) {
      mapa.set(fila.id_empleado, []);
    }
    mapa.get(fila.id_empleado).push(fila);
  }
  return mapa;
}

// Verifica si un barbero puede atender completamente el intervalo [slotInicio, slotFin]
function barberoDisponibleEnIntervalo(
  turnos,
  citas,
  bloqueos,
  slotInicioSeg,
  slotFinSeg,
  slotInicioStr,
  slotFinStr
) {
  const cubiertoPorHorario = turnos.some(
    (t) => t.inicio <= slotInicioSeg && t.fin >= slotFinSeg
  );
  if (!cubiertoPorHorario) {
    return false;
  }

  const chocaConCita = citas.some(
    (c) => slotInicioStr < c.fecha_hora_fin && slotFinStr > c.fecha_hora_inicio
  );
  if (chocaConCita) {
    return false;
  }

  const chocaConBloqueo = bloqueos.some(
    (b) => slotInicioStr < b.fecha_hora_fin && slotFinStr > b.fecha_hora_inicio
  );
  return !chocaConBloqueo;
}

// GET /api/citas/disponibilidad?fecha=YYYY-MM-DD&id_servicio=N[&id_empleado=M]
async function consultarDisponibilidad(usuario, query = {}) {
  const esCliente = usuario.rol === 'Cliente';
  const esAdmin = usuario.rol === 'Administrador';
  const esEmpleado = usuario.rol === 'Empleado';

  if (
    esCliente &&
    (query.id_empleado !== undefined ||
      query.barbero !== undefined ||
      query.id_barbero !== undefined)
  ) {
    throw crearError(
      'El cliente no puede seleccionar al barbero en la consulta de disponibilidad',
      400
    );
  }

  const { fecha, diaSemana } = validarFecha(query.fecha);
  const idServicio = validarIdServicioQuery(query.id_servicio);

  const ahora = obtenerAhoraBogota();
  if (fecha < ahora.fecha) {
    throw crearError(
      'No se puede consultar disponibilidad para una fecha pasada',
      400
    );
  }

  let idBarberia;
  let nombreBarberia;
  let idEmpleadoFiltro = null;

  if (esCliente) {
    const barberia = await clientesModel.obtenerBarberiaVinculadaPorUsuarioId(
      usuario.id_usuario
    );
    if (!barberia) {
      throw crearError(
        'Debe estar vinculado activamente a una barbería para consultar disponibilidad',
        403
      );
    }
    idBarberia = barberia.id_barberia;
    nombreBarberia = barberia.nombre;
  } else if (esAdmin) {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    idBarberia = barberia.id_barberia;
    nombreBarberia = barberia.nombre;

    if (query.id_empleado !== undefined && query.id_empleado !== '') {
      if (
        typeof query.id_empleado !== 'string' ||
        !/^\d+$/.test(query.id_empleado.trim())
      ) {
        throw crearError('El filtro id_empleado no es válido', 400);
      }
      idEmpleadoFiltro = Number(query.id_empleado.trim());
      if (!Number.isSafeInteger(idEmpleadoFiltro) || idEmpleadoFiltro <= 0) {
        throw crearError('El filtro id_empleado no es válido', 400);
      }
      const emp = await empleadosModel.buscarEmpleadoPorIdYBarberia(
        idEmpleadoFiltro,
        idBarberia
      );
      if (!emp) {
        throw crearError('Empleado no encontrado en esta barbería', 404);
      }
      if (
        Number(emp.empleado_estado) !== 1 ||
        emp.vinculo_estado !== 'activa' ||
        Number(emp.usuario_estado) !== 1
      ) {
        throw crearError('El empleado seleccionado no se encuentra activo', 409);
      }
    }
  } else if (esEmpleado) {
    const emp = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!emp) {
      throw crearError(
        'No se encontró un perfil de empleado activo para consultar disponibilidad',
        403
      );
    }
    if (query.id_empleado !== undefined && query.id_empleado !== '') {
      if (String(emp.id_empleado) !== String(query.id_empleado).trim()) {
        throw crearError(
          'El barbero únicamente puede consultar su propia disponibilidad',
          403
        );
      }
    }
    idBarberia = emp.id_barberia;
    nombreBarberia = emp.barberia_nombre;
    idEmpleadoFiltro = emp.id_empleado;
  } else {
    throw crearError('No tiene permisos para consultar disponibilidad', 403);
  }

  await validarBarberiaOperativa(idBarberia);

  const [servicio] = await obtenerServiciosActivosParaCita(idBarberia, [
    idServicio,
  ]);
  const duracionSeg = servicio.duracion * 60;

  const respuestaBase = {
    zona_horaria: ZONA_HORARIA,
    barberia: {
      id_barberia: idBarberia,
      nombre: nombreBarberia,
    },
    fecha,
    dia_semana: diaSemana,
    nombre_dia: NOMBRES_DIAS[diaSemana],
    intervalo_minutos: 15,
    servicio: {
      id_servicio: servicio.id_servicio,
      nombre: servicio.nombre,
      precio: servicio.precio,
      duracion: servicio.duracion,
    },
  };

  const idsEmpleados =
    idEmpleadoFiltro !== null
      ? [idEmpleadoFiltro]
      : await citasModel.listarEmpleadosActivosIdsPorBarberia(idBarberia);
  if (idsEmpleados.length === 0) {
    return { ...respuestaBase, horarios_disponibles: [] };
  }

  const [horariosFilas, citasFilas, bloqueosFilas] = await Promise.all([
    citasModel.listarHorariosActivosPorEmpleadosYDia(idsEmpleados, diaSemana),
    citasModel.listarCitasActivasPorEmpleadosYFecha(idsEmpleados, fecha),
    citasModel.listarBloqueosActivosPorEmpleadosYFecha(idsEmpleados, fecha),
  ]);

  if (horariosFilas.length === 0) {
    return { ...respuestaBase, horarios_disponibles: [] };
  }

  const horariosPorEmp = new Map();
  let minInicio = SEGUNDOS_POR_DIA;
  let maxFin = 0;

  for (const h of horariosFilas) {
    const inicio = horaASegundos(h.hora_inicio);
    const fin = horaASegundos(h.hora_fin);
    if (!horariosPorEmp.has(h.id_empleado)) {
      horariosPorEmp.set(h.id_empleado, []);
    }
    horariosPorEmp.get(h.id_empleado).push({ inicio, fin });
    if (inicio < minInicio) minInicio = inicio;
    if (fin > maxFin) maxFin = fin;
  }

  const citasPorEmp = agruparPorEmpleado(citasFilas);
  const bloqueosPorEmp = agruparPorEmpleado(bloqueosFilas);

  // Alinea el inicio al siguiente múltiplo de 15 minutos
  const inicioGrilla =
    Math.ceil(minInicio / INTERVALO_SEGUNDOS) * INTERVALO_SEGUNDOS;
  const esHoy = fecha === ahora.fecha;
  const horarios_disponibles = [];

  for (
    let slotInicio = inicioGrilla;
    slotInicio + duracionSeg <= maxFin;
    slotInicio += INTERVALO_SEGUNDOS
  ) {
    if (esHoy && slotInicio <= ahora.segundosDia) {
      continue;
    }

    const slotFin = slotInicio + duracionSeg;
    const slotInicioStr = segundosADateTime(fecha, slotInicio);
    const slotFinStr = segundosADateTime(fecha, slotFin);

    let hayDisponible = false;
    for (const [idEmpleado, turnos] of horariosPorEmp.entries()) {
      const citas = citasPorEmp.get(idEmpleado) || [];
      const bloqueos = bloqueosPorEmp.get(idEmpleado) || [];

      if (
        barberoDisponibleEnIntervalo(
          turnos,
          citas,
          bloqueos,
          slotInicio,
          slotFin,
          slotInicioStr,
          slotFinStr
        )
      ) {
        hayDisponible = true;
        break;
      }
    }

    if (hayDisponible) {
      horarios_disponibles.push({
        hora_inicio: segundosAHora(slotInicio),
        hora_fin: segundosAHora(slotFin),
      });
    }
  }

  return {
    ...respuestaBase,
    horarios_disponibles,
  };
}

// POST /api/citas — Creación transaccional de cita (Cliente, Administrador o Empleado)
async function crearCita(usuario, datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de la cita son obligatorios', 400);
  }

  if (datos.servicios !== undefined) {
    throw crearError('Cada cita debe tener un solo servicio (use id_servicio)', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_PERMITIDOS_CREACION.has(campo)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${noPermitidos.join(', ')}`,
      400
    );
  }

  const esCliente = usuario.rol === 'Cliente';
  const esAdmin = usuario.rol === 'Administrador';
  const esEmpleado = usuario.rol === 'Empleado';

  if (esCliente) {
    if (datos.id_cliente !== undefined) {
      throw crearError('El cliente no puede enviar id_cliente', 400);
    }
    if (datos.id_empleado !== undefined) {
      throw crearError(
        'El cliente no puede seleccionar al barbero; se asigna automáticamente',
        400
      );
    }
  } else if (datos.id_cliente === undefined) {
    throw crearError('El id_cliente es obligatorio', 400);
  }

  const { fecha, diaSemana } = validarFecha(datos.fecha);
  const { horaInicio, segundos: slotInicioSeg } = validarHoraInicio(
    datos.hora_inicio,
    esCliente
  );
  const idServicio = validarEnteroPositivo(datos.id_servicio, 'id_servicio');
  const idHijo =
    datos.id_hijo === undefined || datos.id_hijo === null
      ? null
      : validarEnteroPositivo(datos.id_hijo, 'id_hijo');
  const idClienteParam = esCliente
    ? null
    : validarEnteroPositivo(datos.id_cliente, 'id_cliente');
  const idEmpleadoParam =
    datos.id_empleado === undefined || datos.id_empleado === null
      ? null
      : validarEnteroPositivo(datos.id_empleado, 'id_empleado');

  const ahora = obtenerAhoraBogota();
  if (fecha < ahora.fecha) {
    throw crearError('No se puede agendar una cita en una fecha pasada', 400);
  }
  if (fecha === ahora.fecha && slotInicioSeg <= ahora.segundosDia) {
    throw crearError('No se puede agendar una cita en un horario ya pasado', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Resolver barbería y empleado propio si aplica
    let idBarberia;
    let idEmpleadoPropio = null;

    if (esCliente) {
      const cliente = await clientesModel.buscarClientePorUsuarioId(
        usuario.id_usuario,
        connection
      );
      if (!cliente) {
        throw crearError('No se encontró un perfil de cliente para este usuario', 404);
      }

      const vinculoActivo = await clientesModel.buscarVinculoActivoPorCliente(
        cliente.id_cliente,
        connection,
        true
      );
      if (!vinculoActivo) {
        throw crearError(
          'Debe estar vinculado activamente a una barbería para agendar citas',
          403
        );
      }
      idBarberia = vinculoActivo.id_barberia;
      var idClienteEfectivo = cliente.id_cliente;
      var idClienteBarberia = vinculoActivo.id_cliente_barberia;
      var nombreBarberia = vinculoActivo.nombre;
    } else {
      if (esAdmin) {
        const barberiaAdmin = await obtenerBarberiaDeAdmin(
          usuario.id_usuario,
          connection
        );
        idBarberia = barberiaAdmin.id_barberia;
        var nombreBarberia = barberiaAdmin.nombre;
      } else if (esEmpleado) {
        const empActivo = await empleadosModel.buscarEmpleadoActivoPorUsuario(
          usuario.id_usuario,
          connection
        );
        if (!empActivo) {
          throw crearError(
            'No se encontró un perfil de empleado activo para registrar citas',
            403
          );
        }
        idBarberia = empActivo.id_barberia;
        idEmpleadoPropio = empActivo.id_empleado;
        var nombreBarberia = empActivo.barberia_nombre;

        if (idEmpleadoParam !== null && idEmpleadoParam !== idEmpleadoPropio) {
          throw crearError(
            'El barbero solo puede registrar citas asignadas a sí mismo',
            403
          );
        }
      }

      const vinculoCliente = await citasModel.buscarVinculoActivoPorClienteYBarberia(
        idClienteParam,
        idBarberia,
        connection,
        true
      );
      if (!vinculoCliente) {
        throw crearError(
          'El cliente no se encuentra vinculado activamente a esta barbería',
          404
        );
      }
      var idClienteEfectivo = vinculoCliente.id_cliente;
      var idClienteBarberia = vinculoCliente.id_cliente_barberia;
    }

    // 2. Validar barbería operativa y suscripción vigente
    await validarBarberiaOperativa(idBarberia, connection);

    // 3. Validar beneficiario (hijo activo si aplica) y límite de 1 cita activa por beneficiario
    let hijoInfo = null;
    if (idHijo !== null) {
      hijoInfo = await clientesModel.buscarHijoPorIdYCliente(
        idHijo,
        idClienteEfectivo,
        connection,
        true
      );
      if (!hijoInfo) {
        throw crearError('El hijo indicado no pertenece a este cliente', 404);
      }
      if (Number(hijoInfo.estado) !== 1) {
        throw crearError(
          'El hijo seleccionado está inactivo y no puede agendar nuevas citas',
          409
        );
      }
    }

    const citaActivaExistente = await citasModel.buscarCitaActivaPorBeneficiario(
      idClienteBarberia,
      idHijo,
      connection
    );
    if (citaActivaExistente) {
      throw crearError(
        idHijo === null
          ? 'El cliente titular ya tiene una cita activa pendiente o confirmada'
          : 'Este hijo ya tiene una cita activa pendiente o confirmada',
        409
      );
    }

    // 4. Validar servicio único activo en esta barbería y calcular rango horario
    const [servicio] = await obtenerServiciosActivosParaCita(
      idBarberia,
      [idServicio],
      connection
    );
    const slotFinSeg = slotInicioSeg + servicio.duracion * 60;
    if (slotFinSeg > SEGUNDOS_POR_DIA) {
      throw crearError(
        'La duración del servicio excede el horario del día seleccionado',
        400
      );
    }

    const slotInicioStr = segundosADateTime(fecha, slotInicioSeg);
    const slotFinStr = segundosADateTime(fecha, slotFinSeg);

    // 5. Determinar barberos candidatos y bloquearlos en orden ascendente para evitar choques concurrentes
    let idsCandidatos = [];
    const idBarberoSolicitado = esEmpleado
      ? idEmpleadoPropio
      : idEmpleadoParam;

    if (idBarberoSolicitado !== null) {
      const emp = await empleadosModel.buscarEmpleadoPorIdYBarberia(
        idBarberoSolicitado,
        idBarberia,
        connection,
        true
      );
      if (!emp) {
        throw crearError('El barbero seleccionado no pertenece a esta barbería', 404);
      }
      if (
        Number(emp.empleado_estado) !== 1 ||
        emp.vinculo_estado !== 'activa' ||
        Number(emp.usuario_estado) !== 1
      ) {
        throw crearError(
          'El barbero seleccionado no se encuentra activo para recibir citas',
          409
        );
      }
      idsCandidatos = [emp.id_empleado];
    } else {
      idsCandidatos = await citasModel.listarEmpleadosActivosIdsPorBarberia(
        idBarberia,
        connection
      );
      if (idsCandidatos.length === 0) {
        throw crearError('No hay barberos activos disponibles en esta barbería', 409);
      }
    }

    await citasModel.bloquearEmpleadosPorIds(idsCandidatos, connection);

    const [horariosFilas, citasFilas, bloqueosFilas] = await Promise.all([
      citasModel.listarHorariosActivosPorEmpleadosYDia(
        idsCandidatos,
        diaSemana,
        connection
      ),
      citasModel.listarCitasActivasPorEmpleadosYFecha(
        idsCandidatos,
        fecha,
        connection
      ),
      citasModel.listarBloqueosActivosPorEmpleadosYFecha(
        idsCandidatos,
        fecha,
        connection
      ),
    ]);

    const horariosPorEmp = new Map();
    for (const h of horariosFilas) {
      if (!horariosPorEmp.has(h.id_empleado)) {
        horariosPorEmp.set(h.id_empleado, []);
      }
      horariosPorEmp.get(h.id_empleado).push({
        inicio: horaASegundos(h.hora_inicio),
        fin: horaASegundos(h.hora_fin),
      });
    }
    const citasPorEmp = agruparPorEmpleado(citasFilas);
    const bloqueosPorEmp = agruparPorEmpleado(bloqueosFilas);

    // Filtra barberos realmente disponibles y elige el de menor carga de citas activas ese día
    const disponibles = [];
    for (const idEmp of idsCandidatos) {
      const turnos = horariosPorEmp.get(idEmp) || [];
      const citas = citasPorEmp.get(idEmp) || [];
      const bloqueos = bloqueosPorEmp.get(idEmp) || [];

      if (
        barberoDisponibleEnIntervalo(
          turnos,
          citas,
          bloqueos,
          slotInicioSeg,
          slotFinSeg,
          slotInicioStr,
          slotFinStr
        )
      ) {
        disponibles.push({ id_empleado: idEmp, carga: citas.length });
      }
    }

    if (disponibles.length === 0) {
      throw crearError(
        idBarberoSolicitado !== null
          ? 'El barbero seleccionado no tiene disponibilidad para la fecha, hora y duración del servicio'
          : 'No hay barberos disponibles para la fecha y hora seleccionadas',
        409
      );
    }

    disponibles.sort((a, b) => a.carga - b.carga || a.id_empleado - b.id_empleado);
    const idEmpleadoAsignado = disponibles[0].id_empleado;

    // 6. Registrar cita ('pendiente') y snapshot en detalle_cita
    const idCita = await citasModel.crearCita(
      {
        id_cliente_barberia: idClienteBarberia,
        id_hijo: idHijo,
        id_empleado: idEmpleadoAsignado,
        fecha_hora_inicio: slotInicioStr,
        fecha_hora_fin: slotFinStr,
        precio_total: servicio.precio,
        duracion_total: servicio.duracion,
        creado_por: usuario.id_usuario,
      },
      connection
    );

    await citasModel.crearDetalleCita(
      {
        id_cita: idCita,
        id_servicio: servicio.id_servicio,
        precio_pactado: servicio.precio,
        duracion_pactada: servicio.duracion,
      },
      connection
    );

    await connection.commit();

    const respuesta = {
      id_cita: idCita,
      estado: 'pendiente',
      zona_horaria: ZONA_HORARIA,
      fecha,
      hora_inicio: horaInicio,
      hora_fin: segundosAHora(slotFinSeg),
      precio_total: servicio.precio,
      duracion_total: servicio.duracion,
      barberia: {
        id_barberia: idBarberia,
        nombre: nombreBarberia,
      },
      servicio: {
        id_servicio: servicio.id_servicio,
        nombre: servicio.nombre,
        precio_pactado: servicio.precio,
        duracion_pactada: servicio.duracion,
      },
      beneficiario: hijoInfo
        ? {
            tipo: 'hijo',
            id_hijo: hijoInfo.id_hijo,
            nombre: `${hijoInfo.nombres} ${hijoInfo.apellidos}`,
          }
        : {
            tipo: 'cliente',
            id_hijo: null,
          },
    };

    if (!esCliente) {
      respuesta.barbero = { id_empleado: idEmpleadoAsignado };
    }

    return respuesta;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Resuelve el alcance de lectura de citas según rol (permite consultar aunque la suscripción esté vencida)
async function resolverAlcanceConsultaCitas(usuario) {
  if (usuario.rol === 'Administrador') {
    const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario);
    return {
      idBarberia: barberia.id_barberia,
      idEmpleado: null,
      idCliente: null,
    };
  }

  if (usuario.rol === 'Empleado') {
    const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
      usuario.id_usuario
    );
    if (!empleado) {
      throw crearError(
        'No se encontró un perfil de empleado activo para consultar sus citas',
        403
      );
    }
    return {
      idBarberia: empleado.id_barberia,
      idEmpleado: empleado.id_empleado,
      idCliente: null,
    };
  }

  if (usuario.rol === 'Cliente') {
    const cliente = await clientesModel.buscarClientePorUsuarioId(
      usuario.id_usuario
    );
    if (!cliente) {
      throw crearError('No se encontró un perfil de cliente para este usuario', 404);
    }
    return {
      idBarberia: null,
      idEmpleado: null,
      idCliente: cliente.id_cliente,
    };
  }

  throw crearError('No tiene permisos para consultar citas', 403);
}

// GET /api/citas — Listado cronológico de citas según el rol reutilizando historial.model
async function listarCitas(usuario, query = {}) {
  const alcance = await resolverAlcanceConsultaCitas(usuario);

  // Reutiliza validación de fecha y estado del servicio de historial
  const { fechaDesde, fechaHasta, estado } = validarFiltrosHistorial({
    fecha_desde: query.fecha,
    fecha_hasta: query.fecha,
    estado: query.estado,
  });

  if (query.id_empleado !== undefined && query.id_empleado !== '') {
    if (usuario.rol !== 'Administrador') {
      throw crearError(
        'Solo el administrador puede filtrar las citas por barbero',
        403
      );
    }
    if (
      typeof query.id_empleado !== 'string' ||
      !/^\d+$/.test(query.id_empleado.trim())
    ) {
      throw crearError('El filtro id_empleado no es válido', 400);
    }
    const idEmpFiltro = Number(query.id_empleado.trim());
    if (!Number.isSafeInteger(idEmpFiltro) || idEmpFiltro <= 0) {
      throw crearError('El filtro id_empleado no es válido', 400);
    }
    alcance.idEmpleado = idEmpFiltro;
  }

  const citas = await historialModel.consultarHistorialCitas({
    ...alcance,
    fechaDesde,
    fechaHasta,
    estado,
    orden: 'ASC',
  });

  return { citas };
}

// GET /api/citas/:id — Detalle de una cita validando permisos de alcance
async function obtenerCitaPorId(usuario, idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la cita no es válido', 400);
  }
  const idCita = Number(idParam);
  if (!Number.isSafeInteger(idCita) || idCita <= 0) {
    throw crearError('El ID de la cita no es válido', 400);
  }

  const alcance = await resolverAlcanceConsultaCitas(usuario);
  const citas = await historialModel.consultarHistorialCitas({
    ...alcance,
    idCita,
    orden: 'ASC',
  });

  if (citas.length === 0) {
    throw crearError('Cita no encontrada o no tiene permisos para consultarla', 404);
  }

  return citas[0];
}

// PATCH /api/citas/:id/confirmar y /api/citas/:id/rechazar
// Permite resolver citas pendientes incluso si la suscripción está vencida (sin eliminar ni alterar precio)
async function resolverCitaPendiente(usuario, idParam, nuevoEstado, datos = {}) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la cita no es válido', 400);
  }
  const idCita = Number(idParam);
  if (!Number.isSafeInteger(idCita) || idCita <= 0) {
    throw crearError('El ID de la cita no es válido', 400);
  }

  let motivo = null;
  if (datos !== undefined && datos !== null) {
    if (typeof datos !== 'object' || Array.isArray(datos)) {
      throw crearError('El cuerpo de la solicitud no es válido', 400);
    }
    const noPermitidos = Object.keys(datos).filter((c) => c !== 'motivo');
    if (noPermitidos.length > 0) {
      throw crearError(
        `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite motivo`,
        400
      );
    }
    if (datos.motivo !== undefined && datos.motivo !== null) {
      if (typeof datos.motivo !== 'string') {
        throw crearError('El motivo debe ser un texto válido', 400);
      }
      const texto = datos.motivo.trim();
      if (texto.length > 255) {
        throw crearError('El motivo no puede superar 255 caracteres', 400);
      }
      motivo = texto || null;
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Resolver barbería y permisos del gestor (sin bloquear si suscripción está vencida)
    let idBarberia;
    let idEmpleadoPropio = null;

    if (usuario.rol === 'Administrador') {
      const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
      idBarberia = barberia.id_barberia;
    } else if (usuario.rol === 'Empleado') {
      const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
        usuario.id_usuario,
        connection
      );
      if (!empleado) {
        throw crearError(
          'No se encontró un perfil de empleado activo para gestionar citas',
          403
        );
      }
      idBarberia = empleado.id_barberia;
      idEmpleadoPropio = empleado.id_empleado;
    } else {
      throw crearError('No tiene permisos para gestionar citas', 403);
    }

    const cita = await citasModel.buscarCitaPorIdYBarberia(
      idCita,
      idBarberia,
      connection,
      true
    );
    if (!cita) {
      throw crearError('Cita no encontrada en esta barbería', 404);
    }

    if (usuario.rol === 'Empleado' && cita.id_empleado !== idEmpleadoPropio) {
      throw crearError('Solo puede gestionar las citas que tiene asignadas', 403);
    }

    if (cita.estado !== 'pendiente') {
      throw crearError(
        `Solo se pueden confirmar o rechazar citas en estado pendiente (estado actual: ${cita.estado})`,
        409
      );
    }

    // Antes de confirmar, verificar nuevamente que el barbero asignado siga activo y disponible
    if (nuevoEstado === 'confirmada') {
      if (!cita.id_empleado) {
        throw crearError(
          'La cita no tiene un barbero asignado y no puede confirmarse',
          409
        );
      }

      const barbero = await empleadosModel.buscarEmpleadoPorIdYBarberia(
        cita.id_empleado,
        idBarberia,
        connection,
        true
      );
      if (
        !barbero ||
        Number(barbero.empleado_estado) !== 1 ||
        barbero.vinculo_estado !== 'activa' ||
        Number(barbero.usuario_estado) !== 1
      ) {
        throw crearError(
          'El barbero asignado no se encuentra activo para confirmar la cita',
          409
        );
      }

      await citasModel.bloquearEmpleadosPorIds([cita.id_empleado], connection);

      const [horariosFilas, citasFilas, bloqueosFilas] = await Promise.all([
        citasModel.listarHorariosActivosPorEmpleadosYDia(
          [cita.id_empleado],
          cita.dia_semana,
          connection
        ),
        citasModel.listarCitasActivasPorEmpleadosYFecha(
          [cita.id_empleado],
          cita.fecha,
          connection
        ),
        citasModel.listarBloqueosActivosPorEmpleadosYFecha(
          [cita.id_empleado],
          cita.fecha,
          connection
        ),
      ]);

      const turnos = horariosFilas.map((h) => ({
        inicio: horaASegundos(h.hora_inicio),
        fin: horaASegundos(h.hora_fin),
      }));
      const otrasCitas = citasFilas.filter((c) => c.id_cita !== cita.id_cita);

      const disponible = barberoDisponibleEnIntervalo(
        turnos,
        otrasCitas,
        bloqueosFilas,
        horaASegundos(cita.hora_inicio),
        horaASegundos(cita.hora_fin),
        cita.fecha_hora_inicio,
        cita.fecha_hora_fin
      );
      if (!disponible) {
        throw crearError(
          'El barbero asignado ya no tiene disponibilidad para confirmar esta cita',
          409
        );
      }
    }

    await citasModel.actualizarEstadoCita(
      {
        id_cita: cita.id_cita,
        estado: nuevoEstado,
        motivo_estado: motivo,
        actualizado_por: usuario.id_usuario,
      },
      connection
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [actualizada] = await historialModel.consultarHistorialCitas({
    idCita,
    orden: 'ASC',
  });
  return actualizada;
}

const CAMPOS_PERMITIDOS_REAGENDAMIENTO = new Set([
  'fecha',
  'hora_inicio',
  'id_empleado',
  'motivo',
]);

// PATCH /api/citas/:id/reagendar — Reagendamiento directo sin modificar el esquema DER V5
// Cliente vuelve la cita a 'pendiente'; Administrador y Barbero autorizado conservan el estado anterior
async function reagendarCita(usuario, idParam, datos) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la cita no es válido', 400);
  }
  const idCita = Number(idParam);
  if (!Number.isSafeInteger(idCita) || idCita <= 0) {
    throw crearError('El ID de la cita no es válido', 400);
  }

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos para reagendar la cita son obligatorios', 400);
  }

  const noPermitidos = Object.keys(datos).filter(
    (c) => !CAMPOS_PERMITIDOS_REAGENDAMIENTO.has(c)
  );
  if (noPermitidos.length > 0) {
    throw crearError(
      `No está permitido modificar: ${noPermitidos.join(', ')}. Solo se permite fecha, hora_inicio, id_empleado y motivo`,
      400
    );
  }

  const esCliente = usuario.rol === 'Cliente';
  const esAdmin = usuario.rol === 'Administrador';
  const esEmpleado = usuario.rol === 'Empleado';

  if (esCliente && datos.id_empleado !== undefined) {
    throw crearError(
      'El cliente no puede seleccionar al barbero al reagendar',
      400
    );
  }

  const { fecha, diaSemana } = validarFecha(datos.fecha);
  const { segundos: slotInicioSeg } = validarHoraInicio(
    datos.hora_inicio,
    esCliente
  );

  const idEmpleadoParam =
    datos.id_empleado === undefined || datos.id_empleado === null
      ? null
      : validarEnteroPositivo(datos.id_empleado, 'id_empleado');

  let motivo = null;
  if (datos.motivo !== undefined && datos.motivo !== null) {
    if (typeof datos.motivo !== 'string') {
      throw crearError('El motivo debe ser un texto válido', 400);
    }
    const texto = datos.motivo.trim();
    if (texto.length > 255) {
      throw crearError('El motivo no puede superar 255 caracteres', 400);
    }
    motivo = texto || null;
  }

  const ahora = obtenerAhoraBogota();
  if (fecha < ahora.fecha) {
    throw crearError('No se puede reagendar una cita a una fecha pasada', 400);
  }
  if (fecha === ahora.fecha && slotInicioSeg <= ahora.segundosDia) {
    throw crearError('No se puede reagendar una cita a un horario ya pasado', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let cita = null;
    let idEmpleadoPropio = null;

    if (esCliente) {
      const cliente = await clientesModel.buscarClientePorUsuarioId(
        usuario.id_usuario,
        connection
      );
      if (!cliente) {
        throw crearError('No se encontró un perfil de cliente para este usuario', 404);
      }

      cita = await citasModel.buscarCitaPorIdYCliente(
        idCita,
        cliente.id_cliente,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada o no tiene permisos para reagendarla', 404);
      }
    } else if (esAdmin) {
      const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
      cita = await citasModel.buscarCitaPorIdYBarberia(
        idCita,
        barberia.id_barberia,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada en esta barbería', 404);
      }
    } else if (esEmpleado) {
      const empActivo = await empleadosModel.buscarEmpleadoActivoPorUsuario(
        usuario.id_usuario,
        connection
      );
      if (!empActivo) {
        throw crearError(
          'No se encontró un perfil de empleado activo para reagendar citas',
          403
        );
      }
      idEmpleadoPropio = empActivo.id_empleado;

      if (idEmpleadoParam !== null && idEmpleadoParam !== idEmpleadoPropio) {
        throw crearError(
          'El barbero solo puede reagendar citas asignadas a sí mismo',
          403
        );
      }

      cita = await citasModel.buscarCitaPorIdYBarberia(
        idCita,
        empActivo.id_barberia,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada en esta barbería', 404);
      }
      if (cita.id_empleado !== idEmpleadoPropio) {
        throw crearError('Solo puede reagendar las citas que tiene asignadas', 403);
      }
    } else {
      throw crearError('No tiene permisos para reagendar citas', 403);
    }

    if (cita.estado !== 'pendiente' && cita.estado !== 'confirmada') {
      throw crearError(
        `Solo se pueden reagendar citas pendientes o confirmadas (estado actual: ${cita.estado})`,
        409
      );
    }

    // Validar barbería operativa y suscripción vigente para agendar en el nuevo horario
    await validarBarberiaOperativa(cita.id_barberia, connection);

    // Conserva la duración original de la cita
    const slotFinSeg = slotInicioSeg + cita.duracion_total * 60;
    if (slotFinSeg > SEGUNDOS_POR_DIA) {
      throw crearError(
        'La duración de la cita excede el horario del día seleccionado',
        400
      );
    }
    const slotInicioStr = segundosADateTime(fecha, slotInicioSeg);
    const slotFinStr = segundosADateTime(fecha, slotFinSeg);

    // Determinar barberos candidatos
    const idBarberoSolicitado = esEmpleado ? idEmpleadoPropio : idEmpleadoParam;
    let idsCandidatos = [];

    if (idBarberoSolicitado !== null) {
      const emp = await empleadosModel.buscarEmpleadoPorIdYBarberia(
        idBarberoSolicitado,
        cita.id_barberia,
        connection,
        true
      );
      if (!emp) {
        throw crearError('El barbero seleccionado no pertenece a esta barbería', 404);
      }
      if (
        Number(emp.empleado_estado) !== 1 ||
        emp.vinculo_estado !== 'activa' ||
        Number(emp.usuario_estado) !== 1
      ) {
        throw crearError(
          'El barbero seleccionado no se encuentra activo para recibir citas',
          409
        );
      }
      idsCandidatos = [emp.id_empleado];
    } else {
      idsCandidatos = await citasModel.listarEmpleadosActivosIdsPorBarberia(
        cita.id_barberia,
        connection
      );
      if (idsCandidatos.length === 0) {
        throw crearError('No hay barberos activos disponibles en esta barbería', 409);
      }
    }

    await citasModel.bloquearEmpleadosPorIds(idsCandidatos, connection);

    const [horariosFilas, citasFilas, bloqueosFilas] = await Promise.all([
      citasModel.listarHorariosActivosPorEmpleadosYDia(
        idsCandidatos,
        diaSemana,
        connection
      ),
      citasModel.listarCitasActivasPorEmpleadosYFecha(
        idsCandidatos,
        fecha,
        connection
      ),
      citasModel.listarBloqueosActivosPorEmpleadosYFecha(
        idsCandidatos,
        fecha,
        connection
      ),
    ]);

    const horariosPorEmp = new Map();
    for (const h of horariosFilas) {
      if (!horariosPorEmp.has(h.id_empleado)) {
        horariosPorEmp.set(h.id_empleado, []);
      }
      horariosPorEmp.get(h.id_empleado).push({
        inicio: horaASegundos(h.hora_inicio),
        fin: horaASegundos(h.hora_fin),
      });
    }
    const citasPorEmp = agruparPorEmpleado(citasFilas);
    const bloqueosPorEmp = agruparPorEmpleado(bloqueosFilas);

    const disponibles = [];
    for (const idEmp of idsCandidatos) {
      const turnos = horariosPorEmp.get(idEmp) || [];
      // Excluye la propia cita que se está reagendando para permitir ajustes/solapamientos consigo misma
      const otrasCitas = (citasPorEmp.get(idEmp) || []).filter(
        (c) => c.id_cita !== cita.id_cita
      );
      const bloqueos = bloqueosPorEmp.get(idEmp) || [];

      if (
        barberoDisponibleEnIntervalo(
          turnos,
          otrasCitas,
          bloqueos,
          slotInicioSeg,
          slotFinSeg,
          slotInicioStr,
          slotFinStr
        )
      ) {
        disponibles.push({
          id_empleado: idEmp,
          esActual: idEmp === cita.id_empleado ? 0 : 1,
          carga: otrasCitas.length,
        });
      }
    }

    if (disponibles.length === 0) {
      throw crearError(
        idBarberoSolicitado !== null
          ? 'El barbero seleccionado no tiene disponibilidad en el nuevo horario'
          : 'No hay barberos disponibles para la nueva fecha y hora seleccionadas',
        409
      );
    }

    // Si es posible conserva al barbero actual; si no, elige el de menor carga
    disponibles.sort(
      (a, b) => a.esActual - b.esActual || a.carga - b.carga || a.id_empleado - b.id_empleado
    );
    const idEmpleadoAsignado = disponibles[0].id_empleado;

    // Cliente regresa a 'pendiente'; Admin y Barbero conservan el estado anterior
    const nuevoEstado = esCliente ? 'pendiente' : cita.estado;

    await citasModel.reagendarCita(
      {
        id_cita: cita.id_cita,
        id_empleado: idEmpleadoAsignado,
        fecha_hora_inicio: slotInicioStr,
        fecha_hora_fin: slotFinStr,
        estado: nuevoEstado,
        motivo_estado: motivo,
        actualizado_por: usuario.id_usuario,
      },
      connection
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [actualizada] = await historialModel.consultarHistorialCitas({
    idCita,
    orden: 'ASC',
  });
  return actualizada;
}

// PATCH /api/citas/:id/cancelar — Cancelación lógica (reutiliza actualizarEstadoCita, sin borrar ni bloquear por suscripción vencida)
async function cancelarCita(usuario, idParam, datos = {}) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la cita no es válido', 400);
  }
  const idCita = Number(idParam);
  if (!Number.isSafeInteger(idCita) || idCita <= 0) {
    throw crearError('El ID de la cita no es válido', 400);
  }

  let motivo = null;
  if (datos !== undefined && datos !== null) {
    if (typeof datos !== 'object' || Array.isArray(datos)) {
      throw crearError('El cuerpo de la solicitud no es válido', 400);
    }
    const noPermitidos = Object.keys(datos).filter((c) => c !== 'motivo');
    if (noPermitidos.length > 0) {
      throw crearError(
        `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite motivo`,
        400
      );
    }
    if (datos.motivo !== undefined && datos.motivo !== null) {
      if (typeof datos.motivo !== 'string') {
        throw crearError('El motivo debe ser un texto válido', 400);
      }
      const texto = datos.motivo.trim();
      if (texto.length > 255) {
        throw crearError('El motivo no puede superar 255 caracteres', 400);
      }
      motivo = texto || null;
    }
  }

  const motivoFinal =
    motivo || `Cita cancelada por ${usuario.rol.toLowerCase()}`;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let cita = null;

    if (usuario.rol === 'Cliente') {
      const cliente = await clientesModel.buscarClientePorUsuarioId(
        usuario.id_usuario,
        connection
      );
      if (!cliente) {
        throw crearError('No se encontró un perfil de cliente para este usuario', 404);
      }

      cita = await citasModel.buscarCitaPorIdYCliente(
        idCita,
        cliente.id_cliente,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada o no tiene permisos para cancelarla', 404);
      }
    } else if (usuario.rol === 'Administrador') {
      const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
      cita = await citasModel.buscarCitaPorIdYBarberia(
        idCita,
        barberia.id_barberia,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada en esta barbería', 404);
      }
    } else if (usuario.rol === 'Empleado') {
      const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
        usuario.id_usuario,
        connection
      );
      if (!empleado) {
        throw crearError(
          'No se encontró un perfil de empleado activo para cancelar citas',
          403
        );
      }

      cita = await citasModel.buscarCitaPorIdYBarberia(
        idCita,
        empleado.id_barberia,
        connection,
        true
      );
      if (!cita) {
        throw crearError('Cita no encontrada en esta barbería', 404);
      }
      if (cita.id_empleado !== empleado.id_empleado) {
        throw crearError('Solo puede cancelar las citas que tiene asignadas', 403);
      }
    } else {
      throw crearError('No tiene permisos para cancelar citas', 403);
    }

    if (cita.estado !== 'pendiente' && cita.estado !== 'confirmada') {
      throw crearError(
        `Solo se pueden cancelar citas pendientes o confirmadas (estado actual: ${cita.estado})`,
        409
      );
    }

    // Reutiliza actualización lógica (igual que en desvinculación de clientes) y libera el horario
    await citasModel.actualizarEstadoCita(
      {
        id_cita: cita.id_cita,
        estado: 'cancelada',
        motivo_estado: motivoFinal,
        actualizado_por: usuario.id_usuario,
      },
      connection
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [actualizada] = await historialModel.consultarHistorialCitas({
    idCita,
    orden: 'ASC',
  });
  return actualizada;
}

// PATCH /api/citas/:id/completar y /api/citas/:id/no-asistio
// Permite cerrar citas confirmadas aunque la suscripción esté vencida (sin generar ventas ni descontar inventario)
async function cerrarCitaConfirmada(usuario, idParam, nuevoEstado, datos = {}) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la cita no es válido', 400);
  }
  const idCita = Number(idParam);
  if (!Number.isSafeInteger(idCita) || idCita <= 0) {
    throw crearError('El ID de la cita no es válido', 400);
  }

  let motivo = null;
  if (datos !== undefined && datos !== null) {
    if (typeof datos !== 'object' || Array.isArray(datos)) {
      throw crearError('El cuerpo de la solicitud no es válido', 400);
    }
    const noPermitidos = Object.keys(datos).filter((c) => c !== 'motivo');
    if (noPermitidos.length > 0) {
      throw crearError(
        `No está permitido enviar: ${noPermitidos.join(', ')}. Solo se permite motivo`,
        400
      );
    }
    if (datos.motivo !== undefined && datos.motivo !== null) {
      if (typeof datos.motivo !== 'string') {
        throw crearError('El motivo debe ser un texto válido', 400);
      }
      const texto = datos.motivo.trim();
      if (texto.length > 255) {
        throw crearError('El motivo no puede superar 255 caracteres', 400);
      }
      motivo = texto || null;
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let idBarberia;
    let idEmpleadoPropio = null;

    if (usuario.rol === 'Administrador') {
      const barberia = await obtenerBarberiaDeAdmin(usuario.id_usuario, connection);
      idBarberia = barberia.id_barberia;
    } else if (usuario.rol === 'Empleado') {
      const empleado = await empleadosModel.buscarEmpleadoActivoPorUsuario(
        usuario.id_usuario,
        connection
      );
      if (!empleado) {
        throw crearError(
          'No se encontró un perfil de empleado activo para gestionar citas',
          403
        );
      }
      idBarberia = empleado.id_barberia;
      idEmpleadoPropio = empleado.id_empleado;
    } else {
      throw crearError('No tiene permisos para finalizar citas', 403);
    }

    const cita = await citasModel.buscarCitaPorIdYBarberia(
      idCita,
      idBarberia,
      connection,
      true
    );
    if (!cita) {
      throw crearError('Cita no encontrada en esta barbería', 404);
    }

    if (usuario.rol === 'Empleado' && cita.id_empleado !== idEmpleadoPropio) {
      throw crearError('Solo puede finalizar las citas que tiene asignadas', 403);
    }

    if (cita.estado !== 'confirmada') {
      throw crearError(
        `Solo se pueden marcar como ${nuevoEstado} las citas en estado confirmada (estado actual: ${cita.estado})`,
        409
      );
    }

    const ahora = obtenerAhoraBogota();
    const ahoraStr = segundosADateTime(ahora.fecha, ahora.segundosDia);

    if (nuevoEstado === 'completada' && cita.fecha_hora_inicio > ahoraStr) {
      throw crearError(
        'Solo se puede completar una cita confirmada cuyo horario de inicio ya haya llegado',
        409
      );
    }

    if (nuevoEstado === 'no_asistio' && cita.fecha_hora_fin > ahoraStr) {
      throw crearError(
        'Solo se puede marcar como no_asistio una cita confirmada cuyo horario programado ya haya finalizado',
        409
      );
    }

    await citasModel.actualizarEstadoCita(
      {
        id_cita: cita.id_cita,
        estado: nuevoEstado,
        motivo_estado:
          motivo ||
          (nuevoEstado === 'no_asistio'
            ? 'Cliente no asistió a la cita'
            : null),
        actualizado_por: usuario.id_usuario,
      },
      connection
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [actualizada] = await historialModel.consultarHistorialCitas({
    idCita,
    orden: 'ASC',
  });
  return actualizada;
}

module.exports = {
  validarFecha,
  validarHoraInicio,
  segundosADateTime,
  consultarDisponibilidad,
  crearCita,
  listarCitas,
  obtenerCitaPorId,
  resolverCitaPendiente,
  reagendarCita,
  cancelarCita,
  cerrarCitaConfirmada,
  obtenerAhoraBogota,
};
