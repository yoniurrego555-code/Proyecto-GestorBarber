const crypto = require('crypto');
const pool = require('../config/db');
const barberiasModel = require('../models/barberias.model');
const suscripcionesModel = require('../models/suscripciones.model');

const MAX_INTENTOS_CODIGO = 5;
const NOMBRE_ROL_ADMIN = 'Administrador';

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// Valida que el parámetro ID sea un entero positivo
function validarIdBarberia(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID de la barbería no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID de la barbería no es válido', 400);
  }

  return id;
}

// Valida y normaliza los campos permitidos para crear o editar una barbería
function validarDatosBarberia(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de la barbería son obligatorios', 400);
  }

  const { nombre, direccion, telefono, correo } = datos;

  if (typeof nombre !== 'string' || !nombre.trim()) {
    throw crearError('El nombre de la barbería es obligatorio', 400);
  }
  const nombreLimpio = nombre.trim();
  if (nombreLimpio.length > 120) {
    throw crearError('El nombre no puede superar 120 caracteres', 400);
  }

  if (typeof direccion !== 'string' || !direccion.trim()) {
    throw crearError('La dirección de la barbería es obligatoria', 400);
  }
  const direccionLimpia = direccion.trim();
  if (direccionLimpia.length > 180) {
    throw crearError('La dirección no puede superar 180 caracteres', 400);
  }

  if (typeof telefono !== 'string' || !telefono.trim()) {
    throw crearError('El teléfono de la barbería es obligatorio', 400);
  }
  const telefonoLimpio = telefono.trim();
  if (telefonoLimpio.length > 20) {
    throw crearError('El teléfono no puede superar 20 caracteres', 400);
  }

  let correoLimpio = null;
  if (correo !== undefined && correo !== null) {
    if (typeof correo !== 'string') {
      throw crearError('El correo electrónico no es válido', 400);
    }

    const correoRecortado = correo.trim().toLowerCase();
    if (correoRecortado) {
      const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (correoRecortado.length > 150 || !regexCorreo.test(correoRecortado)) {
        throw crearError('Debe ingresar un correo electrónico válido (máximo 150 caracteres)', 400);
      }
      correoLimpio = correoRecortado;
    }
  }

  return {
    nombre: nombreLimpio,
    direccion: direccionLimpia,
    telefono: telefonoLimpio,
    correo: correoLimpio,
  };
}

// Genera un código único de vinculación (ej. GB-A1B2C3D4, 11 caracteres <= varchar(20))
function generarCodigoAleatorio() {
  return `GB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function crearBarberia(datos) {
  const datosValidados = validarDatosBarberia(datos);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const codigoVinculacion = generarCodigoAleatorio();
    const existente = await barberiasModel.buscarBarberiaPorCodigo(codigoVinculacion);

    if (existente) {
      continue;
    }

    try {
      return await barberiasModel.crearBarberia({
        ...datosValidados,
        codigo_vinculacion: codigoVinculacion,
      });
    } catch (error) {
      // Si ocurre una colisión simultánea por índice UNIQUE, reintenta con otro código
      if (error.code === 'ER_DUP_ENTRY') {
        continue;
      }
      throw error;
    }
  }

  throw crearError('No se pudo generar un código de vinculación único', 500);
}

async function listarBarberias() {
  return barberiasModel.listarBarberias();
}

async function obtenerBarberiaPorId(idParam) {
  const idBarberia = validarIdBarberia(idParam);
  const barberia = await barberiasModel.buscarBarberiaPorId(idBarberia);

  if (!barberia) {
    throw crearError('Barbería no encontrada', 404);
  }

  return barberia;
}

async function actualizarBarberia(idParam, datos) {
  const idBarberia = validarIdBarberia(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de la barbería son obligatorios', 400);
  }

  // Bloquea cualquier intento de modificar directamente código de vinculación o estado
  if (
    Object.prototype.hasOwnProperty.call(datos, 'codigo_vinculacion') ||
    Object.prototype.hasOwnProperty.call(datos, 'estado')
  ) {
    throw crearError(
      'No está permitido modificar directamente el código de vinculación ni el estado de la barbería',
      400
    );
  }

  const existente = await barberiasModel.buscarBarberiaPorId(idBarberia);
  if (!existente) {
    throw crearError('Barbería no encontrada', 404);
  }

  const datosValidados = validarDatosBarberia(datos);
  return barberiasModel.actualizarBarberia(idBarberia, datosValidados);
}

// Valida y normaliza los datos del administrador principal
function validarDatosAdministrador(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del administrador son obligatorios', 400);
  }

  const { nombres, apellidos, correo, telefono } = datos;

  if (typeof nombres !== 'string' || !nombres.trim()) {
    throw crearError('Los nombres son obligatorios', 400);
  }
  const nombresLimpios = nombres.trim();
  if (nombresLimpios.length > 80) {
    throw crearError('Los nombres no pueden superar 80 caracteres', 400);
  }

  if (typeof apellidos !== 'string' || !apellidos.trim()) {
    throw crearError('Los apellidos son obligatorios', 400);
  }
  const apellidosLimpios = apellidos.trim();
  if (apellidosLimpios.length > 80) {
    throw crearError('Los apellidos no pueden superar 80 caracteres', 400);
  }

  if (typeof correo !== 'string' || !correo.trim()) {
    throw crearError('El correo electrónico es obligatorio', 400);
  }
  const correoLimpio = correo.trim().toLowerCase();
  const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (correoLimpio.length > 150 || !regexCorreo.test(correoLimpio)) {
    throw crearError('Debe ingresar un correo electrónico válido (máximo 150 caracteres)', 400);
  }

  if (typeof telefono !== 'string' || !telefono.trim()) {
    throw crearError('El teléfono es obligatorio', 400);
  }
  const telefonoLimpio = telefono.trim();
  if (telefonoLimpio.length > 20) {
    throw crearError('El teléfono no puede superar 20 caracteres', 400);
  }

  return {
    nombres: nombresLimpios,
    apellidos: apellidosLimpios,
    correo: correoLimpio,
    telefono: telefonoLimpio,
  };
}

// Registra el administrador principal de una barbería y su vínculo mediante una transacción
async function registrarAdministradorPrincipal(idParam, datos) {
  const idBarberia = validarIdBarberia(idParam);
  const datosValidados = validarDatosAdministrador(datos);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberia = await barberiasModel.buscarBarberiaPorId(idBarberia, connection);
    if (!barberia) {
      throw crearError('Barbería no encontrada', 404);
    }

    const adminExistente = await barberiasModel.buscarAdminPrincipalPorBarberia(
      idBarberia,
      connection
    );
    if (adminExistente) {
      throw crearError('Esta barbería ya tiene un administrador principal registrado', 409);
    }

    const rolAdmin = await barberiasModel.buscarRolPorNombre(NOMBRE_ROL_ADMIN, connection);
    if (!rolAdmin) {
      throw crearError(`No se encontró el rol "${NOMBRE_ROL_ADMIN}" en el sistema`, 500);
    }

    const correoExistente = await barberiasModel.buscarUsuarioPorCorreoBasico(
      datosValidados.correo,
      connection
    );
    if (correoExistente) {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    const usuario = await barberiasModel.crearUsuarioAdminPendiente(
      {
        id_rol: rolAdmin.id_rol,
        ...datosValidados,
      },
      connection
    );

    const vinculo = await barberiasModel.crearVinculoPrincipalBarberia(
      {
        id_usuario: usuario.id_usuario,
        id_barberia: idBarberia,
      },
      connection
    );

    await connection.commit();

    return {
      barberia: {
        id_barberia: barberia.id_barberia,
        nombre: barberia.nombre,
        estado: barberia.estado,
      },
      usuario,
      vinculo,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      if (error.message.includes('correo')) {
        throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
      }
      if (error.message.includes('principal_activo')) {
        throw crearError('Esta barbería ya tiene un administrador principal registrado', 409);
      }
      throw crearError('Conflicto de duplicidad al registrar el administrador principal', 409);
    }

    throw error;
  } finally {
    connection.release();
  }
}

// Regenera el código de vinculación (Superadministrador cualquiera; Administrador solo la suya)
async function regenerarCodigoVinculacion(idParam, usuario) {
  const idBarberia = validarIdBarberia(idParam);
  const barberia = await barberiasModel.buscarBarberiaPorId(idBarberia);

  if (!barberia) {
    throw crearError('Barbería no encontrada', 404);
  }

  if (usuario.rol === 'Administrador') {
    const vinculoActivo = await barberiasModel.buscarVinculoActivoUsuarioBarberia(
      usuario.id_usuario,
      idBarberia
    );

    if (!vinculoActivo) {
      throw crearError(
        'No tiene permisos para regenerar el código de esta barbería',
        403
      );
    }
  } else if (usuario.rol !== 'Superadministrador') {
    throw crearError('No tiene permisos para realizar esta acción', 403);
  }

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const nuevoCodigo = generarCodigoAleatorio();

    if (nuevoCodigo === barberia.codigo_vinculacion) {
      continue;
    }

    const existente = await barberiasModel.buscarBarberiaPorCodigo(nuevoCodigo);
    if (existente) {
      continue;
    }

    try {
      const barberiaActualizada = await barberiasModel.actualizarCodigoVinculacion(
        idBarberia,
        nuevoCodigo
      );

      return {
        id_barberia: barberiaActualizada.id_barberia,
        nombre: barberiaActualizada.nombre,
        codigo_vinculacion: barberiaActualizada.codigo_vinculacion,
      };
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        continue;
      }
      throw error;
    }
  }

  throw crearError('No se pudo generar un nuevo código de vinculación único', 500);
}

// Validación reutilizable para comprobar si una barbería puede realizar nuevas operaciones
async function validarBarberiaOperativa(idBarberia, connection = pool) {
  const barberia = await barberiasModel.buscarBarberiaPorId(idBarberia, connection);
  if (!barberia) {
    throw crearError('Barbería no encontrada', 404);
  }

  if (Number(barberia.estado) !== 1) {
    throw crearError(
      'La barbería se encuentra inactiva y no puede realizar nuevas operaciones',
      403
    );
  }

  const suscripcionVigente = await suscripcionesModel.tieneSuscripcionVigente(
    idBarberia,
    connection
  );
  if (!suscripcionVigente) {
    throw crearError(
      'La suscripción de la barbería no está vigente y no puede realizar nuevas operaciones',
      403
    );
  }

  return {
    barberia,
    fecha_vencimiento_actual: suscripcionVigente.fecha_vencimiento,
  };
}

// Cambia el estado de una barbería (0 = inactiva, 1 = activa) validando requisitos de activación
async function cambiarEstadoBarberia(idParam, datos) {
  const idBarberia = validarIdBarberia(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Debe indicar el nuevo estado de la barbería', 400);
  }

  const { estado } = datos;
  if (estado !== 0 && estado !== 1) {
    throw crearError('El estado debe ser 0 (inactiva) o 1 (activa)', 400);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberia = await suscripcionesModel.buscarBarberiaParaSuscripcion(
      idBarberia,
      connection
    );
    if (!barberia) {
      throw crearError('Barbería no encontrada', 404);
    }

    if (estado === 1) {
      const tieneAdminActivo = await suscripcionesModel.tieneAdministradorPrincipalActivo(
        idBarberia,
        connection
      );
      if (!tieneAdminActivo) {
        throw crearError(
          'No se puede activar la barbería sin un administrador principal activo',
          409
        );
      }

      const suscripcionVigente = await suscripcionesModel.buscarUltimoPeriodoVigente(
        idBarberia,
        connection
      );
      if (!suscripcionVigente) {
        throw crearError(
          'No se puede activar la barbería sin una suscripción vigente',
          409
        );
      }
    }

    const barberiaActualizada = await barberiasModel.actualizarEstadoBarberia(
      idBarberia,
      estado,
      connection
    );

    await connection.commit();
    return barberiaActualizada;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Inicia el reemplazo del administrador principal (nuevo usuario pendiente + vínculo inactivo)
async function iniciarReemplazoAdministrador(idParam, datos) {
  const idBarberia = validarIdBarberia(idParam);
  const datosValidados = validarDatosAdministrador(datos);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberia = await suscripcionesModel.buscarBarberiaParaSuscripcion(
      idBarberia,
      connection
    );
    if (!barberia) {
      throw crearError('Barbería no encontrada', 404);
    }

    const adminActual = await barberiasModel.buscarAdminPrincipalConUsuario(
      idBarberia,
      'activa',
      connection,
      true
    );
    if (!adminActual) {
      throw crearError(
        'La barbería no tiene un administrador principal activo para reemplazar',
        409
      );
    }

    // Bloquea el reemplazo si el administrador actual tiene citas activas asignadas
    const citasActivas = await barberiasModel.contarCitasActivasDeVinculo(
      adminActual.id_usuario_barberia,
      connection
    );
    if (citasActivas > 0) {
      throw crearError(
        `No se puede reemplazar al administrador principal porque tiene ${citasActivas} cita(s) activa(s) asignada(s)`,
        409
      );
    }

    const reemplazoPendiente = await barberiasModel.buscarAdminPrincipalConUsuario(
      idBarberia,
      'inactiva',
      connection,
      true
    );
    if (reemplazoPendiente) {
      throw crearError(
        'Ya existe un reemplazo de administrador principal pendiente para esta barbería',
        409
      );
    }

    const rolAdmin = await barberiasModel.buscarRolPorNombre(NOMBRE_ROL_ADMIN, connection);
    if (!rolAdmin) {
      throw crearError(`No se encontró el rol "${NOMBRE_ROL_ADMIN}" en el sistema`, 500);
    }

    const correoExistente = await barberiasModel.buscarUsuarioPorCorreoBasico(
      datosValidados.correo,
      connection
    );
    if (correoExistente) {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    const usuarioNuevo = await barberiasModel.crearUsuarioAdminPendiente(
      {
        id_rol: rolAdmin.id_rol,
        ...datosValidados,
      },
      connection
    );

    const vinculoNuevo = await barberiasModel.crearVinculoPrincipalPendiente(
      {
        id_usuario: usuarioNuevo.id_usuario,
        id_barberia: idBarberia,
      },
      connection
    );

    await connection.commit();

    return {
      barberia: {
        id_barberia: barberia.id_barberia,
        nombre: barberia.nombre,
        estado: barberia.estado,
      },
      administrador_actual: {
        id_usuario: adminActual.id_usuario,
        nombres: adminActual.nombres,
        apellidos: adminActual.apellidos,
        correo: adminActual.correo,
        vinculo_estado: adminActual.vinculo_estado,
      },
      administrador_nuevo: usuarioNuevo,
      vinculo_nuevo: vinculoNuevo,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY' && error.message.includes('correo')) {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    throw error;
  } finally {
    connection.release();
  }
}

// Confirma el reemplazo retirando al administrador anterior y activando al nuevo en transacción
async function confirmarReemplazoAdministrador(idParam, datos = {}) {
  const idBarberia = validarIdBarberia(idParam);

  let motivoRetiro = 'Reemplazo de administrador principal';
  if (datos && typeof datos === 'object' && !Array.isArray(datos)) {
    if (datos.motivo_retiro !== undefined && datos.motivo_retiro !== null) {
      if (typeof datos.motivo_retiro !== 'string') {
        throw crearError('El motivo de retiro no es válido', 400);
      }
      const motivoLimpio = datos.motivo_retiro.trim();
      if (motivoLimpio.length > 255) {
        throw crearError('El motivo de retiro no puede superar 255 caracteres', 400);
      }
      if (motivoLimpio) {
        motivoRetiro = motivoLimpio;
      }
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberia = await suscripcionesModel.buscarBarberiaParaSuscripcion(
      idBarberia,
      connection
    );
    if (!barberia) {
      throw crearError('Barbería no encontrada', 404);
    }

    const adminAnterior = await barberiasModel.buscarAdminPrincipalConUsuario(
      idBarberia,
      'activa',
      connection,
      true
    );
    if (!adminAnterior) {
      throw crearError(
        'La barbería no tiene un administrador principal activo para reemplazar',
        409
      );
    }

    const adminNuevo = await barberiasModel.buscarAdminPrincipalConUsuario(
      idBarberia,
      'inactiva',
      connection,
      true
    );
    if (!adminNuevo) {
      throw crearError(
        'No existe un reemplazo de administrador principal pendiente para esta barbería',
        404
      );
    }

    // Confirmación permitida solo cuando el nuevo usuario ya activó y verificó su cuenta
    if (
      adminNuevo.rol !== NOMBRE_ROL_ADMIN ||
      Number(adminNuevo.usuario_estado) !== 1 ||
      Number(adminNuevo.correo_verificado) !== 1 ||
      Number(adminNuevo.tiene_password) !== 1
    ) {
      throw crearError(
        'El nuevo administrador debe activar y verificar su cuenta antes de confirmar el reemplazo',
        409
      );
    }

    // Vuelve a validar que el administrador anterior no tenga citas activas al momento de confirmar
    const citasActivas = await barberiasModel.contarCitasActivasDeVinculo(
      adminAnterior.id_usuario_barberia,
      connection
    );
    if (citasActivas > 0) {
      throw crearError(
        `No se puede completar el reemplazo porque el administrador anterior tiene ${citasActivas} cita(s) activa(s) asignada(s)`,
        409
      );
    }

    // Retira primero el vínculo anterior para liberar la restricción UNIQUE principal_activo
    await barberiasModel.retirarVinculoBarberia(
      adminAnterior.id_usuario_barberia,
      motivoRetiro,
      connection
    );
    await barberiasModel.activarVinculoBarberia(
      adminNuevo.id_usuario_barberia,
      connection
    );

    await connection.commit();

    return {
      barberia: {
        id_barberia: barberia.id_barberia,
        nombre: barberia.nombre,
        estado: barberia.estado,
      },
      administrador_anterior: {
        id_usuario: adminAnterior.id_usuario,
        nombres: adminAnterior.nombres,
        apellidos: adminAnterior.apellidos,
        correo: adminAnterior.correo,
        vinculo_estado: 'retirada',
        motivo_retiro: motivoRetiro,
      },
      administrador_nuevo: {
        id_usuario: adminNuevo.id_usuario,
        nombres: adminNuevo.nombres,
        apellidos: adminNuevo.apellidos,
        correo: adminNuevo.correo,
        rol: adminNuevo.rol,
        vinculo_estado: 'activa',
      },
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  validarIdBarberia,
  crearBarberia,
  listarBarberias,
  obtenerBarberiaPorId,
  actualizarBarberia,
  registrarAdministradorPrincipal,
  regenerarCodigoVinculacion,
  validarBarberiaOperativa,
  cambiarEstadoBarberia,
  iniciarReemplazoAdministrador,
  confirmarReemplazoAdministrador,
};
