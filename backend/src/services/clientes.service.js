const pool = require('../config/db');
const barberiasModel = require('../models/barberias.model');
const clientesModel = require('../models/clientes.model');
const { validarBarberiaOperativa } = require('./barberias.service');

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// Valida y normaliza el código de vinculación recibido
function normalizarCodigoVinculacion(codigo) {
  if (typeof codigo !== 'string' || !codigo.trim()) {
    throw crearError('El código de vinculación es obligatorio', 400);
  }

  const codigoLimpio = codigo.trim().toUpperCase();
  if (codigoLimpio.length > 20) {
    throw crearError('El código de vinculación no puede superar 20 caracteres', 400);
  }

  return codigoLimpio;
}

// Consulta el nombre de la barbería asociada a un código antes de confirmar la vinculación
async function consultarBarberiaPorCodigo(codigo) {
  const codigoLimpio = normalizarCodigoVinculacion(codigo);
  const barberia = await barberiasModel.buscarBarberiaPorCodigo(codigoLimpio);

  if (!barberia) {
    throw crearError('No se encontró ninguna barbería con ese código de vinculación', 404);
  }

  await validarBarberiaOperativa(barberia.id_barberia);

  return {
    id_barberia: barberia.id_barberia,
    nombre: barberia.nombre,
  };
}

// Confirma la vinculación del cliente autenticado a una barbería activa con suscripción vigente
async function vincularBarberiaPorCodigo(idUsuario, codigo) {
  const codigoLimpio = normalizarCodigoVinculacion(codigo);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const cliente = await clientesModel.buscarClientePorUsuarioId(idUsuario, connection);
    if (!cliente) {
      throw crearError('No se encontró un perfil de cliente para este usuario', 404);
    }

    const barberia = await barberiasModel.buscarBarberiaPorCodigo(codigoLimpio, connection);
    if (!barberia) {
      throw crearError('No se encontró ninguna barbería con ese código de vinculación', 404);
    }

    // Reutiliza la validación de estado activo y vigencia de suscripción
    await validarBarberiaOperativa(barberia.id_barberia, connection);

    const vinculoActivo = await clientesModel.buscarVinculoActivoPorCliente(
      cliente.id_cliente,
      connection,
      true
    );
    if (vinculoActivo) {
      if (Number(vinculoActivo.id_barberia) === Number(barberia.id_barberia)) {
        throw crearError('Ya se encuentra vinculado activamente a esta barbería', 409);
      }
      throw crearError(
        'Ya se encuentra vinculado activamente a otra barbería',
        409
      );
    }

    const vinculoExistente = await clientesModel.buscarVinculoPorClienteYBarberia(
      cliente.id_cliente,
      barberia.id_barberia,
      connection
    );
    let vinculo;
    let revinculado = false;

    if (vinculoExistente) {
      if (vinculoExistente.estado === 'bloqueada') {
        throw crearError(
          'No puede vincularse a esta barbería porque su vínculo se encuentra bloqueado',
          403
        );
      }

      if (vinculoExistente.estado === 'desvinculada') {
        // Reutiliza el registro existente sin duplicar ni perder el historial
        vinculo = await clientesModel.reactivarVinculoClienteBarberia(
          vinculoExistente.id_cliente_barberia,
          connection
        );
        revinculado = true;
      } else {
        throw crearError('Ya existe un registro de vinculación con esta barbería', 409);
      }
    } else {
      vinculo = await clientesModel.crearVinculoClienteBarberia(
        {
          id_cliente: cliente.id_cliente,
          id_barberia: barberia.id_barberia,
        },
        connection
      );
    }

    await connection.commit();
    return { vinculo, revinculado };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      if (error.message.includes('cliente_activo')) {
        throw crearError('Ya se encuentra vinculado activamente a otra barbería', 409);
      }
      throw crearError('Ya existe un registro de vinculación con esta barbería', 409);
    }

    throw error;
  } finally {
    connection.release();
  }
}

// Desvincula al cliente de su barbería actual (incluso con suscripción vencida)
async function desvincularBarberiaActual(idUsuario, datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Debe confirmar explícitamente la desvinculación', 400);
  }

  if (datos.confirmacion !== true) {
    throw crearError(
      'Debe confirmar explícitamente la desvinculación enviando confirmacion: true',
      400
    );
  }

  let motivo = 'Desvinculación voluntaria del cliente';
  if (datos.motivo !== undefined && datos.motivo !== null) {
    if (typeof datos.motivo !== 'string') {
      throw crearError('El motivo de desvinculación no es válido', 400);
    }
    const motivoLimpio = datos.motivo.trim();
    if (motivoLimpio.length > 255) {
      throw crearError('El motivo de desvinculación no puede superar 255 caracteres', 400);
    }
    if (motivoLimpio) {
      motivo = motivoLimpio;
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const cliente = await clientesModel.buscarClientePorUsuarioId(idUsuario, connection);
    if (!cliente) {
      throw crearError('No se encontró un perfil de cliente para este usuario', 404);
    }

    // No valida estado ni suscripción de la barbería para permitir siempre desvincularse
    const vinculoActivo = await clientesModel.buscarVinculoActivoPorCliente(
      cliente.id_cliente,
      connection,
      true
    );
    if (!vinculoActivo) {
      throw crearError('Actualmente no se encuentra vinculado a ninguna barbería', 404);
    }

    const citasCanceladas = await clientesModel.cancelarCitasActivasPorVinculo(
      {
        id_cliente_barberia: vinculoActivo.id_cliente_barberia,
        id_cliente: cliente.id_cliente,
        id_usuario: idUsuario,
        motivo: 'Cancelada por desvinculación del cliente',
      },
      connection
    );

    const vinculacion = await clientesModel.desvincularClienteBarberia(
      {
        id_cliente_barberia: vinculoActivo.id_cliente_barberia,
        motivo,
      },
      connection
    );

    await connection.commit();

    return {
      citas_canceladas: citasCanceladas,
      vinculacion,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const CAMPOS_EDITABLES_HIJO = new Set(['nombres', 'apellidos', 'fecha_nacimiento']);

// Valida que un parámetro de ruta sea un entero positivo
function validarIdHijo(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del hijo no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del hijo no es válido', 400);
  }

  return id;
}

// Valida fecha YYYY-MM-DD real, no futura y correspondiente a un menor de 18 años
function validarFechaNacimientoMenor(fechaNacimiento) {
  if (typeof fechaNacimiento !== 'string' || !fechaNacimiento.trim()) {
    throw crearError('La fecha de nacimiento es obligatoria', 400);
  }

  const texto = fechaNacimiento.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    throw crearError('La fecha de nacimiento debe tener formato YYYY-MM-DD', 400);
  }

  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const fecha = new Date(anio, mes - 1, dia);

  if (
    fecha.getFullYear() !== anio ||
    fecha.getMonth() !== mes - 1 ||
    fecha.getDate() !== dia
  ) {
    throw crearError('La fecha de nacimiento no corresponde a una fecha válida', 400);
  }

  const hoy = new Date();
  const anioActual = hoy.getFullYear();
  const mesActual = hoy.getMonth() + 1;
  const diaActual = hoy.getDate();

  if (
    anio > anioActual ||
    (anio === anioActual && mes > mesActual) ||
    (anio === anioActual && mes === mesActual && dia > diaActual)
  ) {
    throw crearError('La fecha de nacimiento no puede ser futura', 400);
  }

  let edad = anioActual - anio;
  if (mesActual < mes || (mesActual === mes && diaActual < dia)) {
    edad -= 1;
  }

  if (edad >= 18) {
    throw crearError('Solo se pueden registrar hijos menores de 18 años', 400);
  }

  return texto;
}

// Valida únicamente nombres, apellidos y fecha_nacimiento del hijo
function validarDatosHijo(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del hijo son obligatorios', 400);
  }

  const camposNoPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_EDITABLES_HIJO.has(campo)
  );
  if (camposNoPermitidos.length > 0) {
    throw crearError(
      `No está permitido enviar: ${camposNoPermitidos.join(', ')}. Solo se permite nombres, apellidos y fecha_nacimiento`,
      400
    );
  }

  const { nombres, apellidos, fecha_nacimiento } = datos;

  if (typeof nombres !== 'string' || !nombres.trim()) {
    throw crearError('Los nombres del hijo son obligatorios', 400);
  }
  const nombresLimpios = nombres.trim();
  if (nombresLimpios.length > 80) {
    throw crearError('Los nombres del hijo no pueden superar 80 caracteres', 400);
  }

  if (typeof apellidos !== 'string' || !apellidos.trim()) {
    throw crearError('Los apellidos del hijo son obligatorios', 400);
  }
  const apellidosLimpios = apellidos.trim();
  if (apellidosLimpios.length > 80) {
    throw crearError('Los apellidos del hijo no pueden superar 80 caracteres', 400);
  }

  const fechaValidada = validarFechaNacimientoMenor(fecha_nacimiento);

  return {
    nombres: nombresLimpios,
    apellidos: apellidosLimpios,
    fecha_nacimiento: fechaValidada,
  };
}

// Obtiene el registro de cliente del usuario autenticado o lanza 404
async function obtenerClienteAutenticado(idUsuario, connection = pool) {
  const cliente = await clientesModel.buscarClientePorUsuarioId(idUsuario, connection);
  if (!cliente) {
    throw crearError('No se encontró un perfil de cliente para este usuario', 404);
  }
  return cliente;
}

// Registra un hijo menor de edad asociado al cliente autenticado
async function registrarHijo(idUsuario, datos) {
  const datosValidados = validarDatosHijo(datos);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const cliente = await obtenerClienteAutenticado(idUsuario, connection);

    const duplicado = await clientesModel.buscarHijoDuplicado(
      {
        id_cliente: cliente.id_cliente,
        ...datosValidados,
      },
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya tiene un hijo registrado con los mismos nombres, apellidos y fecha de nacimiento',
        409
      );
    }

    const hijo = await clientesModel.crearHijo(
      {
        id_cliente: cliente.id_cliente,
        ...datosValidados,
      },
      connection
    );

    await connection.commit();
    return hijo;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Lista todos los hijos del cliente autenticado
async function listarHijos(idUsuario) {
  const cliente = await obtenerClienteAutenticado(idUsuario);
  return clientesModel.listarHijosPorCliente(cliente.id_cliente);
}

// Consulta un hijo propio por ID
async function obtenerHijoPorId(idUsuario, idParam) {
  const idHijo = validarIdHijo(idParam);
  const cliente = await obtenerClienteAutenticado(idUsuario);
  const hijo = await clientesModel.buscarHijoPorIdYCliente(idHijo, cliente.id_cliente);

  if (!hijo) {
    throw crearError('Hijo no encontrado', 404);
  }

  return hijo;
}

// Actualiza los datos editables de un hijo propio
async function editarHijo(idUsuario, idParam, datos) {
  const idHijo = validarIdHijo(idParam);
  const datosValidados = validarDatosHijo(datos);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const cliente = await obtenerClienteAutenticado(idUsuario, connection);
    const existente = await clientesModel.buscarHijoPorIdYCliente(
      idHijo,
      cliente.id_cliente,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Hijo no encontrado', 404);
    }

    const duplicado = await clientesModel.buscarHijoDuplicado(
      {
        id_cliente: cliente.id_cliente,
        ...datosValidados,
        excluir_id_hijo: idHijo,
      },
      connection
    );
    if (duplicado) {
      throw crearError(
        'Ya tiene otro hijo registrado con los mismos nombres, apellidos y fecha de nacimiento',
        409
      );
    }

    const hijoActualizado = await clientesModel.actualizarHijo(
      idHijo,
      cliente.id_cliente,
      datosValidados,
      connection
    );

    await connection.commit();
    return hijoActualizado;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Desactiva (0) cancelando citas activas o reactiva (1) un hijo propio
async function cambiarEstadoHijo(idUsuario, idParam, datos) {
  const idHijo = validarIdHijo(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Debe indicar el nuevo estado del hijo', 400);
  }

  const { estado } = datos;
  if (estado !== 0 && estado !== 1) {
    throw crearError('El estado debe ser 0 (inactivo) o 1 (activo)', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const cliente = await obtenerClienteAutenticado(idUsuario, connection);
    const existente = await clientesModel.buscarHijoPorIdYCliente(
      idHijo,
      cliente.id_cliente,
      connection,
      true
    );
    if (!existente) {
      throw crearError('Hijo no encontrado', 404);
    }

    let citasCanceladas = 0;
    if (estado === 0) {
      citasCanceladas = await clientesModel.cancelarCitasActivasPorHijo(
        {
          id_hijo: idHijo,
          id_cliente: cliente.id_cliente,
          id_usuario: idUsuario,
          motivo: 'Cancelada por desactivación del hijo',
        },
        connection
      );
    }

    const hijo = await clientesModel.actualizarEstadoHijo(
      idHijo,
      cliente.id_cliente,
      estado,
      connection
    );

    await connection.commit();
    return {
      citas_canceladas: citasCanceladas,
      hijo,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  consultarBarberiaPorCodigo,
  vincularBarberiaPorCodigo,
  desvincularBarberiaActual,
  registrarHijo,
  listarHijos,
  obtenerHijoPorId,
  editarHijo,
  cambiarEstadoHijo,
};
