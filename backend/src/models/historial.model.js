const pool = require('../config/db');

// Consulta reutilizable de citas e historial (solo lectura) con sus servicios pactados
async function consultarHistorialCitas({
  idCliente = null,
  idBarberia = null,
  idEmpleado = null,
  idCita = null,
  fechaDesde = null,
  fechaHasta = null,
  estado = null,
  orden = 'DESC',
}) {
  const condiciones = [];
  const parametros = [];

  if (idCliente !== null) {
    condiciones.push('cb.id_cliente = ?');
    parametros.push(idCliente);
  }

  if (idBarberia !== null) {
    condiciones.push('cb.id_barberia = ?');
    parametros.push(idBarberia);
  }

  if (idEmpleado !== null) {
    condiciones.push('c.id_empleado = ?');
    parametros.push(idEmpleado);
  }

  if (idCita !== null) {
    condiciones.push('c.id_cita = ?');
    parametros.push(idCita);
  }

  if (fechaDesde) {
    condiciones.push('c.fecha_hora_inicio >= ?');
    parametros.push(`${fechaDesde} 00:00:00`);
  }

  if (fechaHasta) {
    condiciones.push('c.fecha_hora_inicio <= ?');
    parametros.push(`${fechaHasta} 23:59:59`);
  }

  if (estado) {
    condiciones.push('c.estado = ?');
    parametros.push(estado);
  }

  const clausulaWhere =
    condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';
  const direccion = orden === 'ASC' ? 'ASC' : 'DESC';

  const [filas] = await pool.query(
    `SELECT
      c.id_cita,
      DATE_FORMAT(c.fecha_hora_inicio, '%Y-%m-%d') AS fecha,
      DATE_FORMAT(c.fecha_hora_inicio, '%H:%i') AS hora_inicio,
      DATE_FORMAT(c.fecha_hora_fin, '%H:%i') AS hora_fin,
      c.fecha_hora_inicio,
      c.fecha_hora_fin,
      b.id_barberia,
      b.nombre AS barberia_nombre,
      cb.estado AS estado_vinculacion,
      c.id_empleado,
      CONCAT(u_barb.nombres, ' ', u_barb.apellidos) AS barbero_nombre,
      c.precio_total,
      c.duracion_total,
      cl.id_cliente,
      c.id_hijo,
      CONCAT(u_cli.nombres, ' ', u_cli.apellidos) AS titular_nombre,
      CONCAT(h.nombres, ' ', h.apellidos) AS hijo_nombre,
      c.estado,
      c.motivo_estado
    FROM citas c
    INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
    INNER JOIN barberias b ON cb.id_barberia = b.id_barberia
    INNER JOIN clientes cl ON cb.id_cliente = cl.id_cliente
    INNER JOIN usuarios u_cli ON cl.id_usuario = u_cli.id_usuario
    LEFT JOIN hijos h ON c.id_hijo = h.id_hijo
    LEFT JOIN empleados e ON c.id_empleado = e.id_empleado
    LEFT JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
    LEFT JOIN usuarios u_barb ON ub.id_usuario = u_barb.id_usuario
    ${clausulaWhere}
    ORDER BY c.fecha_hora_inicio ${direccion}, c.id_cita ${direccion}`,
    parametros
  );

  if (filas.length === 0) {
    return [];
  }

  // Carga los servicios pactados por cita para evitar truncamiento de GROUP_CONCAT
  const idsCitas = filas.map((fila) => fila.id_cita);
  const [detalles] = await pool.query(
    `SELECT
      dc.id_cita,
      dc.id_servicio,
      s.nombre,
      dc.precio_pactado,
      dc.duracion_pactada
    FROM detalle_cita dc
    INNER JOIN servicios s ON dc.id_servicio = s.id_servicio
    WHERE dc.id_cita IN (?)
    ORDER BY dc.id_detalle_cita ASC`,
    [idsCitas]
  );

  const serviciosPorCita = new Map();
  for (const det of detalles) {
    if (!serviciosPorCita.has(det.id_cita)) {
      serviciosPorCita.set(det.id_cita, []);
    }
    serviciosPorCita.get(det.id_cita).push({
      id_servicio: det.id_servicio,
      nombre: det.nombre,
      precio_pactado: det.precio_pactado,
      duracion_pactada: det.duracion_pactada,
    });
  }

  return filas.map((fila) => ({
    id_cita: fila.id_cita,
    fecha: fila.fecha,
    hora_inicio: fila.hora_inicio,
    hora_fin: fila.hora_fin,
    fecha_hora_inicio: fila.fecha_hora_inicio,
    fecha_hora_fin: fila.fecha_hora_fin,
    barberia: {
      id_barberia: fila.id_barberia,
      nombre: fila.barberia_nombre,
      estado_vinculacion: fila.estado_vinculacion,
    },
    servicios: serviciosPorCita.get(fila.id_cita) || [],
    barbero: fila.id_empleado
      ? {
          id_empleado: fila.id_empleado,
          nombre: fila.barbero_nombre,
        }
      : null,
    precio_total: fila.precio_total,
    duracion_total: fila.duracion_total,
    cliente: {
      id_cliente: fila.id_cliente,
      nombre: fila.titular_nombre,
    },
    beneficiario: fila.id_hijo
      ? {
          tipo: 'hijo',
          id_hijo: fila.id_hijo,
          nombre: fila.hijo_nombre,
        }
      : {
          tipo: 'cliente',
          id_hijo: null,
          nombre: fila.titular_nombre,
        },
    estado: fila.estado,
    motivo_estado: fila.motivo_estado,
  }));
}

module.exports = {
  consultarHistorialCitas,
};
