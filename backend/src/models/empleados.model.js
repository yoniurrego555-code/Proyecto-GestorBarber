const pool = require('../config/db');

// Lista y busca empleados pertenecientes únicamente a la barbería indicada
async function listarEmpleadosPorBarberia(idBarberia, { buscar = null, estado = null } = {}) {
  const condiciones = ['ub.id_barberia = ?'];
  const parametros = [idBarberia];

  if (estado !== null) {
    condiciones.push('e.estado = ?');
    parametros.push(estado);
  }

  if (buscar) {
    const patron = `%${buscar}%`;
    condiciones.push(`(
      u.nombres LIKE ?
      OR u.apellidos LIKE ?
      OR u.correo LIKE ?
      OR u.telefono LIKE ?
      OR CONCAT(u.nombres, ' ', u.apellidos) LIKE ?
    )`);
    parametros.push(patron, patron, patron, patron, patron);
  }

  const [filas] = await pool.query(
    `SELECT
      e.id_empleado,
      e.id_usuario_barberia,
      e.estado AS empleado_estado,
      e.fecha_inicio,
      e.fecha_finalizacion,
      ub.id_barberia,
      ub.es_principal,
      ub.estado AS vinculo_estado,
      ub.fecha_ingreso,
      u.id_usuario,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado AS usuario_estado,
      u.correo_verificado
    FROM empleados e
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE ${condiciones.join(' AND ')}
    ORDER BY e.estado DESC, e.id_empleado DESC`,
    parametros
  );

  return filas;
}

// Consulta un empleado verificando que pertenezca a la barbería indicada
async function buscarEmpleadoPorIdYBarberia(
  idEmpleado,
  idBarberia,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      e.id_empleado,
      e.id_usuario_barberia,
      e.estado AS empleado_estado,
      e.fecha_inicio,
      e.fecha_finalizacion,
      ub.id_barberia,
      ub.es_principal,
      ub.estado AS vinculo_estado,
      ub.fecha_ingreso,
      u.id_usuario,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado AS usuario_estado,
      u.correo_verificado,
      u.fecha_creacion,
      u.fecha_actualizacion
    FROM empleados e
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE e.id_empleado = ?
      AND ub.id_barberia = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idEmpleado, idBarberia]
  );

  return filas[0] || null;
}

// Verifica si otro usuario ya utiliza el correo indicado
async function buscarCorreoEnOtroUsuario(correo, excluirIdUsuario, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_usuario
    FROM usuarios
    WHERE correo = ?
      AND id_usuario <> ?
    LIMIT 1`,
    [correo, excluirIdUsuario]
  );

  return filas[0] || null;
}

// Crea el vínculo de empleado (es_principal = 0, estado = 'activa') en usuario_barberia
async function crearVinculoEmpleado({ id_usuario, id_barberia }, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO usuario_barberia (
      id_usuario,
      id_barberia,
      es_principal,
      fecha_ingreso,
      estado
    ) VALUES (?, ?, 0, NOW(), 'activa')`,
    [id_usuario, id_barberia]
  );

  return resultado.insertId;
}

// Registra el empleado activo asociado al vínculo usuario_barberia
async function crearEmpleado(idUsuarioBarberia, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO empleados (
      id_usuario_barberia,
      estado,
      fecha_inicio
    ) VALUES (?, 1, NOW())`,
    [idUsuarioBarberia]
  );

  return resultado.insertId;
}

// Actualiza únicamente nombres, apellidos, correo, telefono y fecha_actualizacion
async function actualizarDatosUsuarioEmpleado(
  idUsuario,
  { nombres, apellidos, correo, telefono },
  connection
) {
  await connection.query(
    `UPDATE usuarios
    SET
      nombres = ?,
      apellidos = ?,
      correo = ?,
      telefono = ?,
      fecha_actualizacion = NOW()
    WHERE id_usuario = ?`,
    [nombres, apellidos, correo, telefono, idUsuario]
  );
}

// Consulta el empleado activo vinculado a un usuario autenticado
async function buscarEmpleadoActivoPorUsuario(idUsuario, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      e.id_empleado,
      e.id_usuario_barberia,
      e.estado AS empleado_estado,
      ub.id_barberia,
      ub.estado AS vinculo_estado,
      b.nombre AS barberia_nombre,
      u.id_usuario,
      u.nombres,
      u.apellidos
    FROM empleados e
    INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    INNER JOIN barberias b ON ub.id_barberia = b.id_barberia
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    WHERE u.id_usuario = ?
      AND ub.estado = 'activa'
      AND e.estado = 1
    LIMIT 1`,
    [idUsuario]
  );

  return filas[0] || null;
}

// Reasigna todas las citas activas (pendiente o confirmada) a otro empleado en la misma transacción
async function reasignarCitasActivas(
  idEmpleadoOrigen,
  idEmpleadoDestino,
  idUsuarioAdmin,
  connection
) {
  const [resultado] = await connection.query(
    `UPDATE citas
    SET
      id_empleado = ?,
      fecha_actualizacion = NOW(),
      actualizado_por = ?
    WHERE id_empleado = ?
      AND estado IN ('pendiente', 'confirmada')`,
    [idEmpleadoDestino, idUsuarioAdmin, idEmpleadoOrigen]
  );

  return Number(resultado.affectedRows);
}

// Desactiva lógicamente al empleado en empleados, usuario_barberia y usuarios sin eliminar historial
async function desactivarEmpleado(
  { id_empleado, id_usuario_barberia, id_usuario, motivo },
  connection
) {
  await connection.query(
    `UPDATE empleados
    SET
      estado = 0,
      fecha_finalizacion = NOW()
    WHERE id_empleado = ?`,
    [id_empleado]
  );

  await connection.query(
    `UPDATE usuario_barberia
    SET
      estado = 'inactiva',
      fecha_retiro = NOW(),
      motivo_retiro = ?
    WHERE id_usuario_barberia = ?`,
    [motivo, id_usuario_barberia]
  );

  await connection.query(
    `UPDATE usuarios
    SET
      estado = 0,
      fecha_actualizacion = NOW()
    WHERE id_usuario = ?`,
    [id_usuario]
  );
}

// Reactiva lógicamente al empleado reutilizando su registro existente
// Solo reactiva usuarios.estado si su correo ya fue verificado previamente
async function reactivarEmpleado(
  { id_empleado, id_usuario_barberia, id_usuario, correo_verificado },
  connection
) {
  await connection.query(
    `UPDATE usuario_barberia
    SET
      estado = 'activa',
      fecha_retiro = NULL,
      motivo_retiro = NULL
    WHERE id_usuario_barberia = ?`,
    [id_usuario_barberia]
  );

  await connection.query(
    `UPDATE empleados
    SET
      estado = 1,
      fecha_finalizacion = NULL
    WHERE id_empleado = ?`,
    [id_empleado]
  );

  if (Number(correo_verificado) === 1) {
    await connection.query(
      `UPDATE usuarios
      SET
        estado = 1,
        fecha_actualizacion = NOW()
      WHERE id_usuario = ?`,
      [id_usuario]
    );
  }
}

module.exports = {
  listarEmpleadosPorBarberia,
  buscarEmpleadoPorIdYBarberia,
  buscarEmpleadoActivoPorUsuario,
  buscarCorreoEnOtroUsuario,
  crearVinculoEmpleado,
  crearEmpleado,
  actualizarDatosUsuarioEmpleado,
  reasignarCitasActivas,
  desactivarEmpleado,
  reactivarEmpleado,
};
