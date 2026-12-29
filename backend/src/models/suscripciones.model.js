const pool = require('../config/db');

// Bloquea la fila de la barbería dentro de la transacción para evitar renovaciones simultáneas
async function buscarBarberiaParaSuscripcion(idBarberia, connection) {
  const [filas] = await connection.query(
    `SELECT id_barberia, nombre, estado
    FROM barberias
    WHERE id_barberia = ?
    LIMIT 1
    FOR UPDATE`,
    [idBarberia]
  );

  return filas[0] || null;
}

// Verifica si ya existe una suscripción con la misma referencia de pago
async function buscarSuscripcionPorReferencia(referenciaPago, connection) {
  const [filas] = await connection.query(
    `SELECT id_suscripcion
    FROM suscripciones
    WHERE referencia_pago = ?
    LIMIT 1
    FOR UPDATE`,
    [referenciaPago]
  );

  return filas[0] || null;
}

// Cuenta cuántas suscripciones previas tiene la barbería para detectar su primer pago
async function contarSuscripcionesPorBarberia(idBarberia, connection) {
  const [filas] = await connection.query(
    `SELECT COUNT(*) AS total
    FROM suscripciones
    WHERE id_barberia = ?`,
    [idBarberia]
  );

  return Number(filas[0].total);
}

// Obtiene el último período vigente de la barbería (fecha_vencimiento > NOW())
async function buscarUltimoPeriodoVigente(idBarberia, connection) {
  const [filas] = await connection.query(
    `SELECT
      id_suscripcion,
      fecha_inicio,
      fecha_vencimiento
    FROM suscripciones
    WHERE id_barberia = ?
      AND estado = 'activa'
      AND fecha_vencimiento > NOW()
    ORDER BY fecha_vencimiento DESC
    LIMIT 1
    FOR UPDATE`,
    [idBarberia]
  );

  return filas[0] || null;
}

// Verifica si la barbería cuenta con un administrador principal activo y verificado
async function tieneAdministradorPrincipalActivo(idBarberia, connection) {
  const [filas] = await connection.query(
    `SELECT u.id_usuario
    FROM usuario_barberia ub
    INNER JOIN usuarios u ON ub.id_usuario = u.id_usuario
    INNER JOIN roles r ON u.id_rol = r.id_rol
    WHERE ub.id_barberia = ?
      AND ub.es_principal = 1
      AND ub.estado = 'activa'
      AND r.nombre = 'Administrador'
      AND u.estado = 1
      AND u.correo_verificado = 1
    LIMIT 1`,
    [idBarberia]
  );

  return filas.length > 0;
}

// Registra una suscripción calculando inicio y vencimiento con el reloj de MySQL
async function crearSuscripcion(
  {
    id_barberia,
    registrado_por,
    fecha_inicio_base,
    meses,
    valor,
    fecha_pago,
    referencia_pago,
  },
  connection
) {
  // Si hay un período vigente se encadena al vencimiento previo; si no, inicia en NOW()
  const expresionInicio = fecha_inicio_base ? '?' : 'NOW()';
  const expresionVencimiento = fecha_inicio_base
    ? 'DATE_ADD(?, INTERVAL ? MONTH)'
    : 'DATE_ADD(NOW(), INTERVAL ? MONTH)';
  const expresionFechaPago = fecha_pago ? '?' : 'NOW()';

  const parametros = [id_barberia, registrado_por];
  if (fecha_inicio_base) {
    parametros.push(fecha_inicio_base);
    parametros.push(fecha_inicio_base, meses);
  } else {
    parametros.push(meses);
  }
  parametros.push(valor);
  if (fecha_pago) {
    parametros.push(fecha_pago);
  }
  parametros.push(referencia_pago);

  const [resultado] = await connection.query(
    `INSERT INTO suscripciones (
      id_barberia,
      registrado_por,
      fecha_inicio,
      fecha_vencimiento,
      valor,
      fecha_pago,
      referencia_pago,
      estado
    ) VALUES (?, ?, ${expresionInicio}, ${expresionVencimiento}, ?, ${expresionFechaPago}, ?, 'activa')`,
    parametros
  );

  return buscarSuscripcionPorId(resultado.insertId, connection);
}

// Consulta una suscripción con información del responsable y estado de vigencia calculado por fecha
async function buscarSuscripcionPorId(idSuscripcion, connection = pool) {
  const [filas] = await connection.query(
    `SELECT
      s.id_suscripcion,
      s.id_barberia,
      s.registrado_por,
      CONCAT(u.nombres, ' ', u.apellidos) AS responsable_nombre,
      u.correo AS responsable_correo,
      s.fecha_inicio,
      s.fecha_vencimiento,
      s.valor,
      s.fecha_pago,
      s.referencia_pago,
      s.estado,
      CASE
        WHEN s.estado = 'activa' AND s.fecha_inicio <= NOW() AND s.fecha_vencimiento > NOW() THEN 1
        ELSE 0
      END AS vigente,
      CASE
        WHEN s.estado = 'cancelada' THEN 'cancelada'
        WHEN s.estado = 'pendiente' THEN 'pendiente'
        WHEN s.fecha_vencimiento <= NOW() THEN 'vencida'
        WHEN s.fecha_inicio > NOW() THEN 'programada'
        ELSE 'vigente'
      END AS estado_vigencia
    FROM suscripciones s
    INNER JOIN usuarios u ON s.registrado_por = u.id_usuario
    WHERE s.id_suscripcion = ?
    LIMIT 1`,
    [idSuscripcion]
  );

  return filas[0] || null;
}

// Activa una barbería tras su primer pago
async function activarBarberia(idBarberia, connection) {
  await connection.query(
    `UPDATE barberias
    SET estado = 1
    WHERE id_barberia = ?`,
    [idBarberia]
  );
}

// Consulta el historial completo de suscripciones evaluando la vigencia por fechas
async function listarHistorialPorBarberia(idBarberia) {
  const [filas] = await pool.query(
    `SELECT
      s.id_suscripcion,
      s.id_barberia,
      s.registrado_por,
      CONCAT(u.nombres, ' ', u.apellidos) AS responsable_nombre,
      u.correo AS responsable_correo,
      s.fecha_inicio,
      s.fecha_vencimiento,
      s.valor,
      s.fecha_pago,
      s.referencia_pago,
      s.estado,
      CASE
        WHEN s.estado = 'activa' AND s.fecha_inicio <= NOW() AND s.fecha_vencimiento > NOW() THEN 1
        ELSE 0
      END AS vigente,
      CASE
        WHEN s.estado = 'cancelada' THEN 'cancelada'
        WHEN s.estado = 'pendiente' THEN 'pendiente'
        WHEN s.fecha_vencimiento <= NOW() THEN 'vencida'
        WHEN s.fecha_inicio > NOW() THEN 'programada'
        ELSE 'vigente'
      END AS estado_vigencia
    FROM suscripciones s
    INNER JOIN usuarios u ON s.registrado_por = u.id_usuario
    WHERE s.id_barberia = ?
    ORDER BY s.fecha_vencimiento DESC, s.id_suscripcion DESC`,
    [idBarberia]
  );

  return filas;
}

// Verifica si la barbería tiene una suscripción activa vigente (sin bloquear filas)
async function tieneSuscripcionVigente(idBarberia, connection = pool) {
  const [filas] = await connection.query(
    `SELECT fecha_vencimiento
    FROM suscripciones
    WHERE id_barberia = ?
      AND estado = 'activa'
      AND fecha_vencimiento > NOW()
    ORDER BY fecha_vencimiento DESC
    LIMIT 1`,
    [idBarberia]
  );

  return filas[0] || null;
}

module.exports = {
  buscarBarberiaParaSuscripcion,
  buscarSuscripcionPorReferencia,
  contarSuscripcionesPorBarberia,
  buscarUltimoPeriodoVigente,
  tieneAdministradorPrincipalActivo,
  crearSuscripcion,
  activarBarberia,
  listarHistorialPorBarberia,
  tieneSuscripcionVigente,
};
