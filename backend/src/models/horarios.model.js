const pool = require('../config/db');

// Lista todos los horarios (activos e inactivos) de un empleado ordenados por día y hora
async function listarHorariosPorEmpleado(idEmpleado, connection = pool, bloquear = false) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      id_horario,
      id_empleado,
      dia_semana,
      TIME_FORMAT(hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(hora_fin, '%H:%i:%s') AS hora_fin,
      estado
    FROM horarios_empleados
    WHERE id_empleado = ?
    ORDER BY dia_semana ASC, hora_inicio ASC, id_horario ASC
    ${clausulaBloqueo}`,
    [idEmpleado]
  );

  return filas;
}

// Busca un horario específico validando que pertenezca al empleado indicado
async function buscarHorarioPorIdYEmpleado(
  idHorario,
  idEmpleado,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      id_horario,
      id_empleado,
      dia_semana,
      TIME_FORMAT(hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(hora_fin, '%H:%i:%s') AS hora_fin,
      estado
    FROM horarios_empleados
    WHERE id_horario = ?
      AND id_empleado = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idHorario, idEmpleado]
  );

  return filas[0] || null;
}

// Inserta un nuevo bloque horario para un empleado en horarios_empleados
async function crearHorario(
  { id_empleado, dia_semana, hora_inicio, hora_fin, estado },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO horarios_empleados (
      id_empleado,
      dia_semana,
      hora_inicio,
      hora_fin,
      estado
    ) VALUES (?, ?, ?, ?, ?)`,
    [id_empleado, dia_semana, hora_inicio, hora_fin, estado]
  );

  return resultado.insertId;
}

// Actualiza un bloque horario existente de un empleado
async function actualizarHorario(
  idHorario,
  idEmpleado,
  { dia_semana, hora_inicio, hora_fin, estado },
  connection
) {
  await connection.query(
    `UPDATE horarios_empleados
    SET
      dia_semana = ?,
      hora_inicio = ?,
      hora_fin = ?,
      estado = ?
    WHERE id_horario = ?
      AND id_empleado = ?`,
    [dia_semana, hora_inicio, hora_fin, estado, idHorario, idEmpleado]
  );
}

// Actualiza únicamente el estado (1 = activo, 0 = descanso/inactivo) de un horario
async function actualizarEstadoHorario(idHorario, idEmpleado, estado, connection) {
  await connection.query(
    `UPDATE horarios_empleados
    SET estado = ?
    WHERE id_horario = ?
      AND id_empleado = ?`,
    [estado, idHorario, idEmpleado]
  );
}

// Elimina físicamente un bloque horario de un empleado
async function eliminarHorario(idHorario, idEmpleado, connection) {
  await connection.query(
    `DELETE FROM horarios_empleados
    WHERE id_horario = ?
      AND id_empleado = ?`,
    [idHorario, idEmpleado]
  );
}

// Consulta las citas activas (pendiente o confirmada) asignadas a un empleado
// WEEKDAY() devuelve 0=Lunes..6=Domingo, por lo que +1 coincide con dia_semana (1..7)
async function listarCitasActivasPorEmpleado(idEmpleado, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      id_cita,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d') AS fecha_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d') AS fecha_fin,
      TIME_FORMAT(fecha_hora_inicio, '%H:%i:%s') AS hora_inicio,
      TIME_FORMAT(fecha_hora_fin, '%H:%i:%s') AS hora_fin,
      WEEKDAY(fecha_hora_inicio) + 1 AS dia_semana_inicio,
      WEEKDAY(fecha_hora_fin) + 1 AS dia_semana_fin,
      estado
    FROM citas
    WHERE id_empleado = ?
      AND estado IN ('pendiente', 'confirmada')
    ORDER BY fecha_hora_inicio ASC, id_cita ASC`,
    [idEmpleado]
  );

  return filas;
}

// Consulta los bloqueos de horario activos de un empleado (DER V5: bloqueos_horarios)
async function listarBloqueosActivosPorEmpleado(idEmpleado, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      id_bloqueo,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      motivo
    FROM bloqueos_horarios
    WHERE id_empleado = ?
      AND estado = 1
    ORDER BY fecha_hora_inicio ASC, id_bloqueo ASC`,
    [idEmpleado]
  );

  return filas;
}

module.exports = {
  listarHorariosPorEmpleado,
  buscarHorarioPorIdYEmpleado,
  crearHorario,
  actualizarHorario,
  actualizarEstadoHorario,
  eliminarHorario,
  listarCitasActivasPorEmpleado,
  listarBloqueosActivosPorEmpleado,
};
