const pool = require('../config/db');

// Busca el registro de cliente asociado a un usuario
async function buscarClientePorUsuarioId(idUsuario, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      id_cliente,
      id_usuario,
      tipo_documento,
      numero_documento,
      fecha_registro
    FROM clientes
    WHERE id_usuario = ?
    LIMIT 1`,
    [idUsuario]
  );

  return filas[0] || null;
}

// Busca el vínculo activo de un cliente junto con el nombre de la barbería
async function buscarVinculoActivoPorCliente(
  idCliente,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      cb.id_cliente_barberia,
      cb.id_cliente,
      cb.id_barberia,
      b.nombre,
      cb.fecha_vinculacion,
      cb.estado
    FROM cliente_barberia cb
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    WHERE cb.id_cliente = ?
      AND cb.estado = 'activa'
    LIMIT 1
    ${clausulaBloqueo}`,
    [idCliente]
  );

  return filas[0] || null;
}

// Verifica si ya existe un registro de vinculación para el par cliente-barbería
async function buscarVinculoPorClienteYBarberia(
  idCliente,
  idBarberia,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT id_cliente_barberia, estado
    FROM cliente_barberia
    WHERE id_cliente = ?
      AND id_barberia = ?
    LIMIT 1
    FOR UPDATE`,
    [idCliente, idBarberia]
  );

  return filas[0] || null;
}

// Inserta la vinculación activa entre el cliente y la barbería
async function crearVinculoClienteBarberia({ id_cliente, id_barberia }, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO cliente_barberia (
      id_cliente,
      id_barberia,
      fecha_vinculacion,
      estado
    ) VALUES (?, ?, NOW(), 'activa')`,
    [id_cliente, id_barberia]
  );

  const [filas] = await connection.query(
    `SELECT
      cb.id_cliente_barberia,
      cb.id_barberia,
      b.nombre,
      cb.fecha_vinculacion,
      cb.estado
    FROM cliente_barberia cb
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    WHERE cb.id_cliente_barberia = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Consulta un vínculo cliente-barbería con el nombre de la barbería
async function buscarVinculoConBarberiaPorId(idClienteBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      cb.id_cliente_barberia,
      cb.id_barberia,
      b.nombre,
      cb.fecha_vinculacion,
      cb.fecha_desvinculacion,
      cb.estado,
      cb.motivo_desvinculacion
    FROM cliente_barberia cb
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    WHERE cb.id_cliente_barberia = ?
    LIMIT 1`,
    [idClienteBarberia]
  );

  return filas[0] || null;
}

// Reactiva un vínculo previamente desvinculado reutilizando su registro e historial
async function reactivarVinculoClienteBarberia(idClienteBarberia, connection) {
  await connection.query(
    `UPDATE cliente_barberia
    SET
      estado = 'activa',
      fecha_vinculacion = NOW(),
      fecha_desvinculacion = NULL,
      motivo_desvinculacion = NULL
    WHERE id_cliente_barberia = ?`,
    [idClienteBarberia]
  );

  return buscarVinculoConBarberiaPorId(idClienteBarberia, connection);
}

// Cancela las citas activas (pendiente o confirmada) del cliente y sus hijos en esa barbería
async function cancelarCitasActivasPorVinculo(
  { id_cliente_barberia, id_cliente, id_usuario, motivo },
  connection
) {
  const [resultado] = await connection.query(
    `UPDATE citas c
    LEFT JOIN hijos h ON c.id_hijo = h.id_hijo
    SET
      c.estado = 'cancelada',
      c.motivo_estado = ?,
      c.fecha_actualizacion = NOW(),
      c.actualizado_por = ?
    WHERE c.id_cliente_barberia = ?
      AND c.estado IN ('pendiente', 'confirmada')
      AND (c.id_hijo IS NULL OR h.id_cliente = ?)`,
    [motivo, id_usuario, id_cliente_barberia, id_cliente]
  );

  return Number(resultado.affectedRows);
}

// Desvincula al cliente actualizando el estado sin eliminar el registro ni su historial
async function desvincularClienteBarberia(
  { id_cliente_barberia, motivo },
  connection
) {
  await connection.query(
    `UPDATE cliente_barberia
    SET
      estado = 'desvinculada',
      fecha_desvinculacion = NOW(),
      motivo_desvinculacion = ?
    WHERE id_cliente_barberia = ?`,
    [motivo, id_cliente_barberia]
  );

  return buscarVinculoConBarberiaPorId(id_cliente_barberia, connection);
}

// Lista todos los hijos registrados por un cliente (activos primero)
async function listarHijosPorCliente(idCliente, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      id_hijo,
      id_cliente,
      nombres,
      apellidos,
      DATE_FORMAT(fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
      estado,
      fecha_registro
    FROM hijos
    WHERE id_cliente = ?
    ORDER BY estado DESC, id_hijo DESC`,
    [idCliente]
  );

  return filas;
}

// Busca un hijo verificando que pertenezca al cliente indicado
async function buscarHijoPorIdYCliente(
  idHijo,
  idCliente,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      id_hijo,
      id_cliente,
      nombres,
      apellidos,
      DATE_FORMAT(fecha_nacimiento, '%Y-%m-%d') AS fecha_nacimiento,
      estado,
      fecha_registro
    FROM hijos
    WHERE id_hijo = ?
      AND id_cliente = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idHijo, idCliente]
  );

  return filas[0] || null;
}

// Verifica si ya existe un hijo del mismo cliente con iguales nombres, apellidos y fecha de nacimiento
async function buscarHijoDuplicado(
  { id_cliente, nombres, apellidos, fecha_nacimiento, excluir_id_hijo = null },
  connection = pool
) {
  const parametros = [id_cliente, nombres, apellidos, fecha_nacimiento];
  let clausulaExclusion = '';

  if (excluir_id_hijo !== null) {
    clausulaExclusion = 'AND id_hijo <> ?';
    parametros.push(excluir_id_hijo);
  }

  const [filas] = await connection.query(
    `SELECT id_hijo
    FROM hijos
    WHERE id_cliente = ?
      AND LOWER(TRIM(nombres)) = LOWER(?)
      AND LOWER(TRIM(apellidos)) = LOWER(?)
      AND fecha_nacimiento = ?
      ${clausulaExclusion}
    LIMIT 1`,
    parametros
  );

  return filas[0] || null;
}

// Registra un hijo menor de edad activo asociado al cliente
async function crearHijo(
  { id_cliente, nombres, apellidos, fecha_nacimiento },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO hijos (
      id_cliente,
      nombres,
      apellidos,
      fecha_nacimiento,
      estado,
      fecha_registro
    ) VALUES (?, ?, ?, ?, 1, NOW())`,
    [id_cliente, nombres, apellidos, fecha_nacimiento]
  );

  return buscarHijoPorIdYCliente(resultado.insertId, id_cliente, connection);
}

// Actualiza únicamente nombres, apellidos y fecha_nacimiento de un hijo propio
async function actualizarHijo(
  idHijo,
  idCliente,
  { nombres, apellidos, fecha_nacimiento },
  connection
) {
  await connection.query(
    `UPDATE hijos
    SET
      nombres = ?,
      apellidos = ?,
      fecha_nacimiento = ?
    WHERE id_hijo = ?
      AND id_cliente = ?`,
    [nombres, apellidos, fecha_nacimiento, idHijo, idCliente]
  );

  return buscarHijoPorIdYCliente(idHijo, idCliente, connection);
}

// Cancela todas las citas activas (pendiente o confirmada) de un hijo del cliente
async function cancelarCitasActivasPorHijo(
  { id_hijo, id_cliente, id_usuario, motivo },
  connection
) {
  const [resultado] = await connection.query(
    `UPDATE citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    SET
      c.estado = 'cancelada',
      c.motivo_estado = ?,
      c.fecha_actualizacion = NOW(),
      c.actualizado_por = ?
    WHERE c.id_hijo = ?
      AND cb.id_cliente = ?
      AND c.estado IN ('pendiente', 'confirmada')`,
    [motivo, id_usuario, id_hijo, id_cliente]
  );

  return Number(resultado.affectedRows);
}

// Cambia únicamente el estado (0 = inactivo, 1 = activo) de un hijo propio
async function actualizarEstadoHijo(idHijo, idCliente, estado, connection) {
  await connection.query(
    `UPDATE hijos
    SET estado = ?
    WHERE id_hijo = ?
      AND id_cliente = ?`,
    [estado, idHijo, idCliente]
  );

  return buscarHijoPorIdYCliente(idHijo, idCliente, connection);
}

// Obtiene la barbería vinculada activamente a partir del id_usuario del cliente
async function obtenerBarberiaVinculadaPorUsuarioId(idUsuario) {
  const [filas] = await pool.query(
    `SELECT
      b.id_barberia,
      b.nombre,
      cb.fecha_vinculacion
    FROM clientes c
    INNER JOIN cliente_barberia cb ON c.id_cliente = cb.id_cliente
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    WHERE c.id_usuario = ?
      AND cb.estado = 'activa'
    LIMIT 1`,
    [idUsuario]
  );

  return filas[0] || null;
}

module.exports = {
  buscarClientePorUsuarioId,
  buscarVinculoActivoPorCliente,
  buscarVinculoPorClienteYBarberia,
  buscarVinculoConBarberiaPorId,
  crearVinculoClienteBarberia,
  reactivarVinculoClienteBarberia,
  cancelarCitasActivasPorVinculo,
  desvincularClienteBarberia,
  listarHijosPorCliente,
  buscarHijoPorIdYCliente,
  buscarHijoDuplicado,
  crearHijo,
  actualizarHijo,
  cancelarCitasActivasPorHijo,
  actualizarEstadoHijo,
  obtenerBarberiaVinculadaPorUsuarioId,
};
