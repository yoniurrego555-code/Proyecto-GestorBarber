const pool = require('../config/db');

// Lista los bloqueos temporales de un empleado con filtros opcionales de estado y rango de fechas
async function listarBloqueosPorEmpleado(
  idEmpleado,
  { estado = null, fechaDesde = null, fechaHasta = null } = {},
  connection = pool
) {
  const condiciones = ['b.id_empleado = ?'];
  const parametros = [idEmpleado];

  if (estado !== null) {
    condiciones.push('b.estado = ?');
    parametros.push(estado);
  }

  if (fechaDesde) {
    condiciones.push('b.fecha_hora_fin > ?');
    parametros.push(`${fechaDesde} 00:00:00`);
  }

  if (fechaHasta) {
    condiciones.push('b.fecha_hora_inicio < DATE_ADD(?, INTERVAL 1 DAY)');
    parametros.push(`${fechaHasta} 00:00:00`);
  }

  const [filas] = await connection.query(
    `SELECT
      b.id_bloqueo,
      b.id_empleado,
      DATE_FORMAT(b.fecha_hora_inicio, '%Y-%m-%d') AS fecha,
      DATE_FORMAT(b.fecha_hora_inicio, '%H:%i') AS hora_inicio,
      DATE_FORMAT(b.fecha_hora_fin, '%H:%i') AS hora_fin,
      DATE_FORMAT(b.fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(b.fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      b.motivo,
      b.estado,
      b.registrado_por,
      CONCAT(u.nombres, ' ', u.apellidos) AS registrado_por_nombre
    FROM bloqueos_horarios b
    INNER JOIN usuarios u ON b.registrado_por = u.id_usuario
    WHERE ${condiciones.join(' AND ')}
    ORDER BY b.fecha_hora_inicio ASC, b.id_bloqueo ASC`,
    parametros
  );

  return filas;
}

// Consulta un bloqueo específico verificando que pertenezca al empleado indicado
async function buscarBloqueoPorIdYEmpleado(
  idBloqueo,
  idEmpleado,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      b.id_bloqueo,
      b.id_empleado,
      DATE_FORMAT(b.fecha_hora_inicio, '%Y-%m-%d') AS fecha,
      DATE_FORMAT(b.fecha_hora_inicio, '%H:%i') AS hora_inicio,
      DATE_FORMAT(b.fecha_hora_fin, '%H:%i') AS hora_fin,
      DATE_FORMAT(b.fecha_hora_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_hora_inicio,
      DATE_FORMAT(b.fecha_hora_fin, '%Y-%m-%d %H:%i:%s') AS fecha_hora_fin,
      b.motivo,
      b.estado,
      b.registrado_por,
      CONCAT(u.nombres, ' ', u.apellidos) AS registrado_por_nombre
    FROM bloqueos_horarios b
    INNER JOIN usuarios u ON b.registrado_por = u.id_usuario
    WHERE b.id_bloqueo = ?
      AND b.id_empleado = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idBloqueo, idEmpleado]
  );

  return filas[0] || null;
}

// Verifica si existe otro bloqueo activo que se superponga con [inicio, fin)
async function buscarBloqueoSuperpuesto(
  idEmpleado,
  fechaHoraInicio,
  fechaHoraFin,
  connection
) {
  const [filas] = await connection.query(
    `SELECT
      id_bloqueo,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i') AS fecha_hora_fin,
      motivo
    FROM bloqueos_horarios
    WHERE id_empleado = ?
      AND estado = 1
      AND fecha_hora_inicio < ?
      AND fecha_hora_fin > ?
    LIMIT 1
    FOR UPDATE`,
    [idEmpleado, fechaHoraFin, fechaHoraInicio]
  );

  return filas[0] || null;
}

// Verifica si existe alguna cita activa (pendiente o confirmada) que se superponga con [inicio, fin)
async function buscarCitaActivaSuperpuesta(
  idEmpleado,
  fechaHoraInicio,
  fechaHoraFin,
  connection
) {
  const [filas] = await connection.query(
    `SELECT
      id_cita,
      estado,
      DATE_FORMAT(fecha_hora_inicio, '%Y-%m-%d %H:%i') AS fecha_hora_inicio,
      DATE_FORMAT(fecha_hora_fin, '%Y-%m-%d %H:%i') AS fecha_hora_fin
    FROM citas
    WHERE id_empleado = ?
      AND estado IN ('pendiente', 'confirmada')
      AND fecha_hora_inicio < ?
      AND fecha_hora_fin > ?
    ORDER BY fecha_hora_inicio ASC
    LIMIT 1
    FOR UPDATE`,
    [idEmpleado, fechaHoraFin, fechaHoraInicio]
  );

  return filas[0] || null;
}

// Inserta un bloqueo temporal activo en bloqueos_horarios (DER V5)
async function crearBloqueo(
  { id_empleado, fecha_hora_inicio, fecha_hora_fin, motivo, registrado_por },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO bloqueos_horarios (
      id_empleado,
      fecha_hora_inicio,
      fecha_hora_fin,
      motivo,
      estado,
      registrado_por
    ) VALUES (?, ?, ?, ?, 1, ?)`,
    [id_empleado, fecha_hora_inicio, fecha_hora_fin, motivo, registrado_por]
  );

  return resultado.insertId;
}

// Desactiva lógicamente un bloqueo (conserva el registro histórico)
async function desactivarBloqueo(idBloqueo, idEmpleado, connection) {
  await connection.query(
    `UPDATE bloqueos_horarios
    SET estado = 0
    WHERE id_bloqueo = ?
      AND id_empleado = ?`,
    [idBloqueo, idEmpleado]
  );
}

module.exports = {
  listarBloqueosPorEmpleado,
  buscarBloqueoPorIdYEmpleado,
  buscarBloqueoSuperpuesto,
  buscarCitaActivaSuperpuesta,
  crearBloqueo,
  desactivarBloqueo,
};
