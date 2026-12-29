const pool = require('../config/db');
const { buscarVinculoConBarberiaPorId } = require('./clientes.model');

// Lista y busca clientes que tienen o tuvieron vinculación con la barbería del administrador
async function listarClientesPorBarberia(idBarberia, { buscar = null, estado = null } = {}) {
  const condiciones = ['cb.id_barberia = ?'];
  const parametros = [idBarberia];

  if (estado) {
    condiciones.push('cb.estado = ?');
    parametros.push(estado);
  }

  if (buscar) {
    const patron = `%${buscar}%`;
    condiciones.push(`(
      u.nombres LIKE ?
      OR u.apellidos LIKE ?
      OR u.correo LIKE ?
      OR u.telefono LIKE ?
      OR c.numero_documento LIKE ?
      OR CONCAT(u.nombres, ' ', u.apellidos) LIKE ?
    )`);
    parametros.push(patron, patron, patron, patron, patron, patron);
  }

  const [filas] = await pool.query(
    `SELECT
      cb.id_cliente_barberia,
      c.id_cliente,
      u.id_usuario,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      c.tipo_documento,
      c.numero_documento,
      u.estado AS usuario_estado,
      u.correo_verificado,
      cb.estado AS vinculo_estado,
      cb.fecha_vinculacion,
      cb.fecha_desvinculacion,
      cb.motivo_desvinculacion,
      (SELECT COUNT(*) FROM hijos h WHERE h.id_cliente = c.id_cliente) AS total_hijos
    FROM cliente_barberia cb
    INNER JOIN clientes c ON cb.id_cliente = c.id_cliente
    INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
    WHERE ${condiciones.join(' AND ')}
    ORDER BY
      CASE cb.estado
        WHEN 'activa' THEN 1
        WHEN 'desvinculada' THEN 2
        ELSE 3
      END,
      cb.fecha_vinculacion DESC,
      c.id_cliente DESC`,
    parametros
  );

  return filas;
}

// Consulta un cliente específico únicamente si pertenece o perteneció a la barbería indicada
async function buscarDetalleClienteEnBarberia(
  idBarberia,
  idCliente,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      cb.id_cliente_barberia,
      cb.id_barberia,
      cb.estado AS vinculo_estado,
      cb.fecha_vinculacion,
      cb.fecha_desvinculacion,
      cb.motivo_desvinculacion,
      c.id_cliente,
      u.id_usuario,
      u.nombres,
      u.apellidos,
      u.correo,
      u.telefono,
      c.tipo_documento,
      c.numero_documento,
      c.fecha_registro AS cliente_fecha_registro,
      u.estado AS usuario_estado,
      u.correo_verificado
    FROM cliente_barberia cb
    INNER JOIN clientes c ON cb.id_cliente = c.id_cliente
    INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
    WHERE cb.id_barberia = ?
      AND cb.id_cliente = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idBarberia, idCliente]
  );

  return filas[0] || null;
}

// Bloquea (desactiva) el vínculo de un cliente dentro de la barbería sin afectar su cuenta global
async function desactivarVinculoPorAdmin(
  { id_cliente_barberia, motivo },
  connection
) {
  await connection.query(
    `UPDATE cliente_barberia
    SET
      estado = 'bloqueada',
      fecha_desvinculacion = NOW(),
      motivo_desvinculacion = ?
    WHERE id_cliente_barberia = ?`,
    [motivo, id_cliente_barberia]
  );

  return buscarVinculoConBarberiaPorId(id_cliente_barberia, connection);
}

module.exports = {
  listarClientesPorBarberia,
  buscarDetalleClienteEnBarberia,
  desactivarVinculoPorAdmin,
};
