const pool = require('../config/db');

// Obtiene los IDs de empleados activos con vínculo y usuario activos en una barbería
async function listarEmpleadosActivosIdsPorBarberia(
  idBarberia,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT e.id_empleado
    FROM empleados e
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    WHERE ub.id_barberia = ?
      AND ub.estado = 'activa'
      AND e.estado = 1
      AND u.estado = 1
    ORDER BY e.id_empleado ASC`,
    [idBarberia]
  );

  return filas.map((fila) => fila.id_empleado);
}

// Consulta en lote los turnos laborales activos (estado = 1) de varios empleados para un día
async function listarHorariosActivosPorEmpleadosYDia(
  idsEmpleados,
  diaSemana,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT
      id_empleado,
      TIME_FORMAT(hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(hora_fin, '%H:%i:%s') AS hora_fin
    FROM horarios_empleados
    WHERE id_empleado IN (?)
      AND dia_semana = ?
      AND estado = 1
    ORDER BY id_empleado ASC, hora_inicio ASC`,
    [idsEmpleados, diaSemana]
  );

  return filas;
}

// Consulta en lote las citas activas (pendiente/confirmada) que se cruzan con una fecha dada
async function listarCitasActivasPorEmpleadosYFecha(
  idsEmpleados,
  fecha,
  connection = pool
) {
  const inicioDia = `${fecha} 00:00:00`;
  const [filas] = await connection.query(
    `SELECT
      id_cita,
      id_empleado,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin
    FROM citas
    WHERE id_empleado IN (?)
      AND estado IN ('pendiente', 'confirmada')
      AND fecha_hora_inicio < DATE_ADD(?, INTERVAL 1 DAY)
      AND fecha_hora_fin > ?
    ORDER BY id_empleado ASC, fecha_hora_inicio ASC`,
    [idsEmpleados, inicioDia, inicioDia]
  );

  return filas;
}

// Consulta en lote los bloqueos de horario activos que se cruzan con una fecha dada
async function listarBloqueosActivosPorEmpleadosYFecha(
  idsEmpleados,
  fecha,
  connection = pool
) {
  const inicioDia = `${fecha} 00:00:00`;
  const [filas] = await connection.query(
    `SELECT
      id_empleado,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin
    FROM bloqueos_horarios
    WHERE id_empleado IN (?)
      AND estado = 1
      AND fecha_hora_inicio < DATE_ADD(?, INTERVAL 1 DAY)
      AND fecha_hora_fin > ?
    ORDER BY id_empleado ASC, fecha_hora_inicio ASC`,
    [idsEmpleados, inicioDia, inicioDia]
  );

  return filas;
}

// Busca y bloquea el vínculo cliente-barbería activo por id_cliente e id_barberia
async function buscarVinculoActivoPorClienteYBarberia(
  idCliente,
  idBarberia,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      cb.id_cliente_barberia,
      cb.id_cliente,
      cb.id_barberia,
      b.nombre AS barberia_nombre,
      cb.estado
    FROM cliente_barberia cb
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    WHERE cb.id_cliente = ?
      AND cb.id_barberia = ?
      AND cb.estado = 'activa'
    LIMIT 1
    ${clausulaBloqueo}`,
    [idCliente, idBarberia]
  );

  return filas[0] || null;
}

// Bloquea filas de empleados en orden ascendente para serializar asignaciones concurrentes
async function bloquearEmpleadosPorIds(idsEmpleados, connection) {
  const idsOrdenados = [...idsEmpleados].sort((a, b) => a - b);
  await connection.query(
    `SELECT id_empleado
    FROM empleados
    WHERE id_empleado IN (?)
    ORDER BY id_empleado ASC
    FOR UPDATE`,
    [idsOrdenados]
  );
}

// Verifica si ya existe una cita activa (pendiente/confirmada) para el titular o un hijo específico
async function buscarCitaActivaPorBeneficiario(
  idClienteBarberia,
  idHijo,
  connection
) {
  const condicionHijo = idHijo === null ? 'id_hijo IS NULL' : 'id_hijo = ?';
  const parametros =
    idHijo === null ? [idClienteBarberia] : [idClienteBarberia, idHijo];

  const [filas] = await connection.query(
    `SELECT id_cita, estado,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio
    FROM citas
    WHERE id_cliente_barberia = ?
      AND ${condicionHijo}
      AND estado IN ('pendiente', 'confirmada')
    LIMIT 1
    FOR UPDATE`,
    parametros
  );

  return filas[0] || null;
}

// Inserta la cita en estado inicial 'pendiente'
async function crearCita(
  {
    id_cliente_barberia,
    id_hijo,
    id_empleado,
    fecha_hora_inicio,
    fecha_hora_fin,
    precio_total,
    duracion_total,
    creado_por,
  },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO citas (
      id_cliente_barberia,
      id_hijo,
      id_empleado,
      fecha_hora_inicio,
      fecha_hora_fin,
      precio_total,
      duracion_total,
      estado,
      fecha_creacion,
      fecha_actualizacion,
      actualizado_por,
      creado_por
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente', NOW(), NOW(), NULL, ?)`,
    [
      id_cliente_barberia,
      id_hijo,
      id_empleado,
      fecha_hora_inicio,
      fecha_hora_fin,
      precio_total,
      duracion_total,
      creado_por,
    ]
  );

  return resultado.insertId;
}

// Guarda el snapshot de precio y duración del servicio en detalle_cita
async function crearDetalleCita(
  { id_cita, id_servicio, precio_pactado, duracion_pactada },
  connection
) {
  await connection.query(
    `INSERT INTO detalle_cita (
      id_cita,
      id_servicio,
      precio_pactado,
      duracion_pactada
    ) VALUES (?, ?, ?, ?)`,
    [id_cita, id_servicio, precio_pactado, duracion_pactada]
  );
}

// Busca y bloquea una cita verificando que pertenezca a la barbería indicada
async function buscarCitaPorIdYBarberia(
  idCita,
  idBarberia,
  connection,
  bloquear = true
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      c.id_cita,
      c.id_cliente_barberia,
      c.id_hijo,
      c.id_empleado,
      DATE_FORMAT(c.fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(c.fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      DATE_FORMAT(c.fecha_hora_inicio, '%Y-%m-%d') AS fecha,
      TIME_FORMAT(c.fecha_hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(c.fecha_hora_fin, '%H:%i:%s') AS hora_fin,
      WEEKDAY(c.fecha_hora_inicio) + 1 AS dia_semana,
      c.precio_total,
      c.duracion_total,
      c.estado,
      c.motivo_estado,
      cb.id_barberia
    FROM citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    WHERE c.id_cita = ?
      AND cb.id_barberia = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idCita, idBarberia]
  );

  return filas[0] || null;
}

// Actualiza únicamente el estado, motivo_estado y auditoría sin alterar precio ni duración
async function actualizarEstadoCita(
  { id_cita, estado, motivo_estado, actualizado_por },
  connection
) {
  await connection.query(
    `UPDATE citas
    SET
      estado = ?,
      motivo_estado = ?,
      actualizado_por = ?,
      fecha_actualizacion = NOW()
    WHERE id_cita = ?`,
    [estado, motivo_estado, actualizado_por, id_cita]
  );
}

// Busca y bloquea una cita verificando que pertenezca al cliente titular (propia o de sus hijos)
async function buscarCitaPorIdYCliente(
  idCita,
  idCliente,
  connection,
  bloquear = true
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      c.id_cita,
      c.id_cliente_barberia,
      c.id_hijo,
      c.id_empleado,
      DATE_FORMAT(c.fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(c.fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      DATE_FORMAT(c.fecha_hora_inicio, '%Y-%m-%d') AS fecha,
      TIME_FORMAT(c.fecha_hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(c.fecha_hora_fin, '%H:%i:%s') AS hora_fin,
      WEEKDAY(c.fecha_hora_inicio) + 1 AS dia_semana,
      c.precio_total,
      c.duracion_total,
      c.estado,
      c.motivo_estado,
      cb.id_barberia
    FROM citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    WHERE c.id_cita = ?
      AND cb.id_cliente = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idCita, idCliente]
  );

  return filas[0] || null;
}

// Reagenda la cita existente conservando servicio, beneficiario, precio y duración originales
async function reagendarCita(
  {
    id_cita,
    id_empleado,
    fecha_hora_inicio,
    fecha_hora_fin,
    estado,
    motivo_estado,
    actualizado_por,
  },
  connection
) {
  await connection.query(
    `UPDATE citas
    SET
      id_empleado = ?,
      fecha_hora_inicio = ?,
      fecha_hora_fin = ?,
      estado = ?,
      motivo_estado = ?,
      actualizado_por = ?,
      fecha_actualizacion = NOW()
    WHERE id_cita = ?`,
    [
      id_empleado,
      fecha_hora_inicio,
      fecha_hora_fin,
      estado,
      motivo_estado,
      actualizado_por,
      id_cita,
    ]
  );
}

module.exports = {
  listarEmpleadosActivosIdsPorBarberia,
  listarHorariosActivosPorEmpleadosYDia,
  listarCitasActivasPorEmpleadosYFecha,
  listarBloqueosActivosPorEmpleadosYFecha,
  buscarVinculoActivoPorClienteYBarberia,
  bloquearEmpleadosPorIds,
  buscarCitaActivaPorBeneficiario,
  buscarCitaPorIdYBarberia,
  buscarCitaPorIdYCliente,
  crearCita,
  crearDetalleCita,
  actualizarEstadoCita,
  reagendarCita,
};
