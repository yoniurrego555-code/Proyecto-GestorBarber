const pool = require('../config/db');

// Lista y busca servicios pertenecientes únicamente a la barbería indicada
async function listarServiciosPorBarberia(
  idBarberia,
  { buscar = null, estado = null } = {},
  connection = pool
) {
  const condiciones = ['id_barberia = ?'];
  const parametros = [idBarberia];

  if (estado !== null) {
    condiciones.push('estado = ?');
    parametros.push(estado);
  }

  if (buscar) {
    const patron = `%${buscar}%`;
    condiciones.push('(nombre LIKE ? OR descripcion LIKE ?)');
    parametros.push(patron, patron);
  }

  const [filas] = await connection.query(
    `SELECT
      id_servicio,
      id_barberia,
      nombre,
      descripcion,
      precio,
      duracion,
      estado,
      fecha_creacion,
      fecha_actualizacion
    FROM servicios
    WHERE ${condiciones.join(' AND ')}
    ORDER BY estado DESC, nombre ASC, id_servicio ASC`,
    parametros
  );

  return filas;
}

// Consulta un servicio verificando que pertenezca a la barbería indicada
async function buscarServicioPorIdYBarberia(
  idServicio,
  idBarberia,
  connection = pool,
  bloquear = false
) {
  const clausulaBloqueo = bloquear ? 'FOR UPDATE' : '';
  const [filas] = await connection.query(
    `SELECT
      id_servicio,
      id_barberia,
      nombre,
      descripcion,
      precio,
      duracion,
      estado,
      fecha_creacion,
      fecha_actualizacion
    FROM servicios
    WHERE id_servicio = ?
      AND id_barberia = ?
    LIMIT 1
    ${clausulaBloqueo}`,
    [idServicio, idBarberia]
  );

  return filas[0] || null;
}

// Verifica si existe otro servicio con el mismo nombre dentro de la misma barbería
async function buscarNombreDuplicado(
  idBarberia,
  nombre,
  excluirIdServicio = null,
  connection = pool
) {
  const parametros = [idBarberia, nombre];
  let clausulaExclusion = '';

  if (excluirIdServicio !== null) {
    clausulaExclusion = 'AND id_servicio <> ?';
    parametros.push(excluirIdServicio);
  }

  const [filas] = await connection.query(
    `SELECT id_servicio
    FROM servicios
    WHERE id_barberia = ?
      AND LOWER(TRIM(nombre)) = LOWER(?)
      ${clausulaExclusion}
    LIMIT 1`,
    parametros
  );

  return filas[0] || null;
}

// Inserta un nuevo servicio asociado a la barbería (sin asignación individual a barberos)
async function crearServicio(
  { id_barberia, nombre, descripcion, precio, duracion, estado },
  connection
) {
  const [resultado] = await connection.query(
    `INSERT INTO servicios (
      id_barberia,
      nombre,
      descripcion,
      precio,
      duracion,
      estado,
      fecha_creacion,
      fecha_actualizacion
    ) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [id_barberia, nombre, descripcion, precio, duracion, estado]
  );

  return resultado.insertId;
}

// Actualiza los datos editables de un servicio sin afectar los registros históricos de detalle_cita
async function actualizarServicio(
  idServicio,
  idBarberia,
  { nombre, descripcion, precio, duracion, estado },
  connection
) {
  await connection.query(
    `UPDATE servicios
    SET
      nombre = ?,
      descripcion = ?,
      precio = ?,
      duracion = ?,
      estado = ?,
      fecha_actualizacion = NOW()
    WHERE id_servicio = ?
      AND id_barberia = ?`,
    [nombre, descripcion, precio, duracion, estado, idServicio, idBarberia]
  );
}

// Cambia únicamente el estado lógico (1 = activo, 0 = inactivo) del servicio
async function actualizarEstadoServicio(
  idServicio,
  idBarberia,
  estado,
  connection
) {
  await connection.query(
    `UPDATE servicios
    SET
      estado = ?,
      fecha_actualizacion = NOW()
    WHERE id_servicio = ?
      AND id_barberia = ?`,
    [estado, idServicio, idBarberia]
  );
}

// Consulta servicios activos por lista de IDs dentro de una barbería (reutilizable al agendar citas)
async function buscarServiciosPorIdsYBarberia(
  idBarberia,
  idsServicios,
  connection = pool
) {
  const [filas] = await connection.query(
    `SELECT
      id_servicio,
      id_barberia,
      nombre,
      descripcion,
      precio,
      duracion,
      estado
    FROM servicios
    WHERE id_barberia = ?
      AND id_servicio IN (?)`,
    [idBarberia, idsServicios]
  );

  return filas;
}

module.exports = {
  listarServiciosPorBarberia,
  buscarServicioPorIdYBarberia,
  buscarNombreDuplicado,
  crearServicio,
  actualizarServicio,
  actualizarEstadoServicio,
  buscarServiciosPorIdsYBarberia,
};
