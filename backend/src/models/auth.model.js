const pool = require('../config/db');

// Busca un usuario por correo incluyendo el nombre de su rol
async function buscarUsuarioPorCorreo(correo, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      u.id_usuario,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.password_hash,
      u.telefono,
      u.estado,
      u.correo_verificado
    FROM usuarios u
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE u.correo = ?
    LIMIT 1`,
    [correo]
  );

  return filas[0] || null;
}

// Busca un usuario por ID con su estado y rol actuales, sin incluir password_hash
async function buscarUsuarioPorId(idUsuario) {
  const [filas] = await pool.query(
    `SELECT
      u.id_usuario,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado,
      u.correo_verificado
    FROM usuarios u
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE u.id_usuario = ?
    LIMIT 1`,
    [idUsuario]
  );

  return filas[0] || null;
}

// Marca como usados los tokens previos sin utilizar de un usuario según el tipo
async function invalidarTokensPendientes(idUsuario, tipo, connection) {
  await connection.query(
    `UPDATE recuperaciones_password
    SET fecha_uso = NOW()
    WHERE id_usuario = ?
      AND tipo = ?
      AND fecha_uso IS NULL`,
    [idUsuario, tipo]
  );
}

// Registra un nuevo token temporal (activación o recuperación) con vencimiento de 1 hora
async function crearTokenTemporal(idUsuario, tokenHash, tipo, connection) {
  const [resultado] = await connection.query(
    `INSERT INTO recuperaciones_password (
      id_usuario,
      token_hash,
      tipo,
      fecha_creacion,
      fecha_expiracion,
      fecha_uso
    ) VALUES (?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR), NULL)`,
    [idUsuario, tokenHash, tipo]
  );

  const [filas] = await connection.query(
    `SELECT
      id_recuperacion,
      fecha_creacion,
      fecha_expiracion
    FROM recuperaciones_password
    WHERE id_recuperacion = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Busca un token por su hash y tipo, bloqueando la fila dentro de la transacción
async function buscarTokenPorHashYTipo(tokenHash, tipo, connection) {
  const [filas] = await connection.query(
    `SELECT
      rp.id_recuperacion,
      rp.id_usuario,
      rp.tipo,
      rp.fecha_expiracion,
      rp.fecha_uso,
      (rp.fecha_expiracion < NOW()) AS expirado,
      u.id_rol,
      r.nombre AS rol,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      u.estado,
      u.correo_verificado,
      u.password_hash
    FROM recuperaciones_password rp
    INNER JOIN usuarios u ON rp.id_usuario = u.id_usuario
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE rp.token_hash = ?
      AND rp.tipo = ?
    LIMIT 1
    FOR UPDATE`,
    [tokenHash, tipo]
  );

  return filas[0] || null;
}

// Busca un cliente por tipo y número de documento
async function buscarClientePorDocumento(tipoDocumento, numeroDocumento, connection = pool) {
  const [filas] = await connection.query(
    `SELECT id_cliente, id_usuario
    FROM clientes
    WHERE tipo_documento = ?
      AND numero_documento = ?
    LIMIT 1`,
    [tipoDocumento, numeroDocumento]
  );

  return filas[0] || null;
}

// Registra un usuario cliente pendiente de activación con contraseña ya cifrada
async function crearUsuarioCliente(
  { id_rol, nombres, apellidos, correo, password_hash, telefono },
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
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, NOW(), NOW())`,
    [id_rol, nombres, apellidos, correo, password_hash, telefono]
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
      u.correo_verificado
    FROM usuarios u
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE u.id_usuario = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Inserta el registro en la tabla clientes sin vincularlo a ninguna barbería
async function crearRegistroCliente(
  { id_usuario, tipo_documento, numero_documento },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO clientes (
      id_usuario,
      tipo_documento,
      numero_documento,
      fecha_registro
    ) VALUES (?, ?, ?, NOW())`,
    [id_usuario, tipo_documento, numero_documento]
  );

  const [filas] = await connection.query(
    `SELECT
      id_cliente,
      tipo_documento,
      numero_documento,
      fecha_registro
    FROM clientes
    WHERE id_cliente = ?
    LIMIT 1`,
    [resultado.insertId]
  );

  return filas[0];
}

// Activa la cuenta del usuario; si passwordHash es null conserva la contraseña existente
async function activarUsuario(idUsuario, passwordHash, connection) {
  await connection.query(
    `UPDATE usuarios
    SET
      password_hash = COALESCE(?, password_hash),
      estado = 1,
      correo_verificado = 1,
      fecha_actualizacion = NOW()
    WHERE id_usuario = ?`,
    [passwordHash, idUsuario]
  );
}

// Actualiza únicamente la contraseña cifrada y fecha_actualizacion del usuario
async function actualizarPasswordUsuario(idUsuario, passwordHash, connection) {
  await connection.query(
    `UPDATE usuarios
    SET
      password_hash = ?,
      fecha_actualizacion = NOW()
    WHERE id_usuario = ?`,
    [passwordHash, idUsuario]
  );
}

// Actualiza únicamente nombres, apellidos, telefono y fecha_actualizacion del usuario
async function actualizarPerfilUsuario(idUsuario, { nombres, apellidos, telefono }) {
  await pool.query(
    `UPDATE usuarios
    SET
      nombres = ?,
      apellidos = ?,
      telefono = ?,
      fecha_actualizacion = NOW()
    WHERE id_usuario = ?`,
    [nombres, apellidos, telefono, idUsuario]
  );

  return buscarUsuarioPorId(idUsuario);
}

// Marca el token como utilizado dentro de la misma transacción
async function marcarTokenUtilizado(idRecuperacion, connection) {
  await connection.query(
    `UPDATE recuperaciones_password
    SET fecha_uso = NOW()
    WHERE id_recuperacion = ?`,
    [idRecuperacion]
  );
}

module.exports = {
  buscarUsuarioPorCorreo,
  buscarUsuarioPorId,
  buscarClientePorDocumento,
  crearUsuarioCliente,
  crearRegistroCliente,
  invalidarTokensPendientes,
  crearTokenTemporal,
  buscarTokenPorHashYTipo,
  activarUsuario,
  actualizarPasswordUsuario,
  actualizarPerfilUsuario,
  marcarTokenUtilizado,
};
