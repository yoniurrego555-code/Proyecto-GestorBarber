const pool = require('../config/db');

// Consulta todas las barberías registradas
async function listarBarberias() {
  const [filas] = await pool.query(
    `SELECT
      id_barberia,
      nombre,
      direccion,
      telefono,
      correo,
      codigo_vinculacion,
      estado,
      fecha_registro
    FROM barberias
    ORDER BY id_barberia DESC`
  );

  return filas;
}

// Consulta una barbería por su identificador
async function buscarBarberiaPorId(idBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      id_barberia,
      nombre,
      direccion,
      telefono,
      correo,
      codigo_vinculacion,
      estado,
      fecha_registro
    FROM barberias
    WHERE id_barberia = ?
    LIMIT 1`,
    [idBarberia]
  );

  return filas[0] || null;
}

// Consulta una barbería por su código de vinculación
async function buscarBarberiaPorCodigo(codigoVinculacion, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_barberia, nombre, estado
    FROM barberias
    WHERE codigo_vinculacion = ?
    LIMIT 1`,
    [codigoVinculacion]
  );

  return filas[0] || null;
}

// Inserta una nueva barbería inicialmente inactiva (estado = 0)
async function crearBarberia({ nombre, direccion, telefono, correo, codigo_vinculacion }) {
  const [resultado] = await pool.query(
    `INSERT INTO barberias (
      nombre,
      direccion,
      telefono,
      correo,
      codigo_vinculacion,
      estado,
      fecha_registro
    ) VALUES (?, ?, ?, ?, ?, 0, NOW())`,
    [nombre, direccion, telefono, correo, codigo_vinculacion]
  );

  return buscarBarberiaPorId(resultado.insertId);
}

// Actualiza únicamente los datos editables (no permite cambiar código ni estado)
async function actualizarBarberia(idBarberia, { nombre, direccion, telefono, correo }) {
  await pool.query(
    `UPDATE barberias
    SET
      nombre = ?,
      direccion = ?,
      telefono = ?,
      correo = ?
    WHERE id_barberia = ?`,
    [nombre, direccion, telefono, correo, idBarberia]
  );

  return buscarBarberiaPorId(idBarberia);
}

// Busca un rol por nombre en la tabla roles
async function buscarRolPorNombre(nombreRol, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_rol, nombre
    FROM roles
    WHERE nombre = ?
    LIMIT 1`,
    [nombreRol]
  );

  return filas[0] || null;
}

// Verifica si la barbería ya tiene un administrador principal activo
async function buscarAdminPrincipalPorBarberia(idBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_usuario_barberia
    FROM usuario_barberia
    WHERE id_barberia = ?
      AND es_principal = 1
      AND estado = 'activa'
    LIMIT 1`,
    [idBarberia]
  );

  return filas[0] || null;
}

// Verifica si ya existe un usuario con el correo indicado
async function buscarUsuarioPorCorreoBasico(correo, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_usuario
    FROM usuarios
    WHERE correo = ?
    LIMIT 1`,
    [correo]
  );

  return filas[0] || null;
}

// Registra el usuario administrador pendiente de activación (sin contraseña aún)
async function crearUsuarioAdminPendiente(
  { id_rol, nombres, apellidos, correo, telefono },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO usuarios (
      id_rol,
      nombres,
      apellidos,
      correo,
      password_hash,
      telefono,
      estado,
      correo_verificado,
      fecha_creacion,
      fecha_actualizacion
    ) VALUES (?, ?, ?, ?, NULL, ?, 0, 0, NOW(), NOW())`,
    [id_rol, nombres, apellidos, correo, telefono]
  );

  const [filas] = await connection.query(
    `SELECT
      u.id_usuario,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado,
      u.correo_verificado,
      u.fecha_creacion
    FROM usuarios u
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE u.id_usuario = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Vincula al administrador principal con la barbería en usuario_barberia
async function crearVinculoPrincipalBarberia({ id_usuario, id_barberia }, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO usuario_barberia (
      id_usuario,
      id_barberia,
      es_principal,
      fecha_ingreso,
      estado
    ) VALUES (?, ?, 1, NOW(), 'activa')`,
    [id_usuario, id_barberia]
  );

  const [filas] = await connection.query(
    `SELECT
      id_usuario_barberia,
      id_usuario,
      id_barberia,
      es_principal,
      estado,
      fecha_ingreso
    FROM usuario_barberia
    WHERE id_usuario_barberia = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Verifica si un usuario tiene un vínculo activo con la barbería indicada
async function buscarVinculoActivoUsuarioBarberia(idUsuario, idBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_usuario_barberia
    FROM usuario_barberia
    WHERE id_usuario = ?
      AND id_barberia = ?
      AND estado = 'activa'
    LIMIT 1`,
    [idUsuario, idBarberia]
  );

  return filas[0] || null;
}

// Obtiene la barbería vinculada activamente a un usuario en usuario_barberia
async function buscarBarberiaActivaPorUsuario(idUsuario, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      ub.id_usuario_barberia,
      ub.id_barberia,
      ub.es_principal,
      b.nombre,
      b.estado AS barberia_estado
    FROM usuario_barberia ub
    INNER JOIN barberias b ON ub.id_barberia = b.id_barberia
    WHERE ub.id_usuario = ?
      AND ub.estado = 'activa'
    LIMIT 1`,
    [idUsuario]
  );

  return filas[0] || null;
}

// Actualiza únicamente el código de vinculación de la barbería
async function actualizarCodigoVinculacion(idBarberia, codigoVinculacion) {
  await pool.query(
    `UPDATE barberias
    SET codigo_vinculacion = ?
    WHERE id_barberia = ?`,
    [codigoVinculacion, idBarberia]
  );

  return buscarBarberiaPorId(idBarberia);
}

// Inserta un vínculo principal inactivo para un reemplazo pendiente de activación
async function crearVinculoPrincipalPendiente({ id_usuario, id_barberia }, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO usuario_barberia (
      id_usuario,
      id_barberia,
      es_principal,
      fecha_ingreso,
      estado
    ) VALUES (?, ?, 1, NOW(), 'inactiva')`,
    [id_usuario, id_barberia]
  );

  const [filas] = await connection.query(
    `SELECT
      id_usuario_barberia,
      id_usuario,
      id_barberia,
      es_principal,
      estado,
      fecha_ingreso
    FROM usuario_barberia
    WHERE id_usuario_barberia = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Obtiene el vínculo del administrador principal según estado ('activa' o 'inactiva')
async function buscarAdminPrincipalConUsuario(
  idBarberia,
  estadoVinculo,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      ub.id_usuario_barberia,
      ub.id_usuario,
      ub.id_barberia,
      ub.es_principal,
      ub.estado AS vinculo_estado,
      ub.fecha_ingreso,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado AS usuario_estado,
      u.correo_verificado,
      (u.password_hash IS NOT NULL) AS tiene_password
    FROM usuario_barberia ub
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE ub.id_barberia = ?
      AND ub.es_principal = 1
      AND ub.estado = ?
    ORDER BY ub.id_usuario_barberia DESC
    LIMIT 1
    ${clausulaBloqueo}`,
    [idBarberia, estadoVinculo]
  );

  return filas[0] || null;
}

// Cuenta citas activas (pendiente o confirmada) asignadas a un vínculo de usuario_barberia
async function contarCitasActivasDeVinculo(idUsuarioBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT COUNT(*) AS total
    FROM citas c
    INNER JOIN empleados e ON c.id_empleado = e.id_empleado
    WHERE e.id_usuario_barberia = ?
      AND c.estado IN ('pendiente', 'confirmada')`,
    [idUsuarioBarberia]
  );

  return Number(filas[0].total);
}

// Retira el vínculo del administrador principal anterior conservando el historial
async function retirarVinculoBarberia(idUsuarioBarberia, motivoRetiro, connection) {
  await connection.query(
    `UPDATE usuario_barberia
    SET
      estado = 'retirada',
      fecha_retiro = NOW(),
      motivo_retiro = ?
    WHERE id_usuario_barberia = ?`,
    [motivoRetiro, idUsuarioBarberia]
  );
}

// Activa el vínculo del nuevo administrador principal
async function activarVinculoBarberia(idUsuarioBarberia, connection) {
  await connection.query(
    `UPDATE usuario_barberia
    SET
      estado = 'activa',
      fecha_ingreso = NOW()
    WHERE id_usuario_barberia = ?`,
    [idUsuarioBarberia]
  );
}

// Actualiza únicamente el estado de la barbería (sin afectar usuarios ni historial)
async function actualizarEstadoBarberia(idBarberia, estado, connection = pool) {
  await connection.query(
    `UPDATE barberias
    SET estado = ?
    WHERE id_barberia = ?`,
    [estado, idBarberia]
  );

  return buscarBarberiaPorId(idBarberia, connection);
}

module.exports = {
  listarBarberias,
  buscarBarberiaPorId,
  buscarBarberiaPorCodigo,
  crearBarberia,
  actualizarBarberia,
  buscarRolPorNombre,
  buscarAdminPrincipalPorBarberia,
  buscarUsuarioPorCorreoBasico,
  crearUsuarioAdminPendiente,
  crearVinculoPrincipalBarberia,
  crearVinculoPrincipalPendiente,
  buscarAdminPrincipalConUsuario,
  contarCitasActivasDeVinculo,
  retirarVinculoBarberia,
  activarVinculoBarberia,
  buscarVinculoActivoUsuarioBarberia,
  buscarBarberiaActivaPorUsuario,
  actualizarCodigoVinculacion,
  actualizarEstadoBarberia,
};
