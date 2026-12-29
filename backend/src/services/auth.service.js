const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const authModel = require('../models/auth.model');
const { buscarRolPorNombre } = require('../models/barberias.model');
const { generarTokenSeguro, hashearToken } = require('../utils/token');
const {
  enviarCorreoActivacion,
  enviarCorreoRecuperacion,
} = require('./email.service');

const SALT_ROUNDS = 10;
const LONGITUD_MIN_PASSWORD = 8;

const ROLES_PERMITIDOS = [
  'Superadministrador',
  'Administrador',
  'Empleado',
  'Cliente',
];

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// Valida el estado activo, la verificación de correo y el rol permitido
function validarEstadoYRol(usuario) {
  if (Number(usuario.estado) !== 1) {
    throw crearError('Usuario inactivo', 403);
  }

  if (Number(usuario.correo_verificado) !== 1) {
    throw crearError('Debe verificar su correo electrónico antes de iniciar sesión', 403);
  }

  if (!ROLES_PERMITIDOS.includes(usuario.rol)) {
    throw crearError('Rol de usuario no autorizado', 403);
  }
}

// Construye los datos públicos del usuario sin exponer password_hash
function formatearUsuario(usuario) {
  return {
    id_usuario: usuario.id_usuario,
    nombres: usuario.nombres,
    apellidos: usuario.apellidos,
    correo: usuario.correo,
    telefono: usuario.telefono,
    id_rol: usuario.id_rol,
    rol: usuario.rol,
  };
}

// Procesa el inicio de sesión mediante correo y contraseña
async function iniciarSesion(correo, password) {
  const correoNormalizado = correo.trim().toLowerCase();
  const usuario = await authModel.buscarUsuarioPorCorreo(correoNormalizado);

  if (!usuario || !usuario.password_hash) {
    throw crearError('Credenciales inválidas', 401);
  }

  const passwordValida = await bcrypt.compare(password, usuario.password_hash);
  if (!passwordValida) {
    throw crearError('Credenciales inválidas', 401);
  }

  validarEstadoYRol(usuario);

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw crearError('Falta configurar JWT_SECRET en el entorno del servidor', 500);
  }

  const token = jwt.sign(
    {
      id_usuario: usuario.id_usuario,
      id_rol: usuario.id_rol,
      rol: usuario.rol,
    },
    jwtSecret,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );

  return {
    token,
    usuario: formatearUsuario(usuario),
  };
}

// Indica si la cuenta se encuentra pendiente de activación y verificación inicial
function esCuentaPendienteActivacion(usuario) {
  return (
    Number(usuario.estado) === 0 &&
    Number(usuario.correo_verificado) === 0
  );
}

// Valida los datos de registro autónomo de un cliente
function validarDatosRegistroCliente(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos de registro son obligatorios', 400);
  }

  const {
    nombres,
    apellidos,
    tipo_documento,
    numero_documento,
    telefono,
    correo,
    password,
  } = datos;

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

  if (typeof tipo_documento !== 'string' || !tipo_documento.trim()) {
    throw crearError('El tipo de documento es obligatorio', 400);
  }
  const tipoDocumentoLimpio = tipo_documento.trim().toUpperCase();
  if (tipoDocumentoLimpio.length > 10 || !/^[A-Z]{2,10}$/.test(tipoDocumentoLimpio)) {
    throw crearError('El tipo de documento no es válido (máximo 10 letras)', 400);
  }

  if (typeof numero_documento !== 'string' || !numero_documento.trim()) {
    throw crearError('El número de documento es obligatorio', 400);
  }
  const numeroDocumentoLimpio = numero_documento.trim();
  if (numeroDocumentoLimpio.length > 25) {
    throw crearError('El número de documento no puede superar 25 caracteres', 400);
  }

  if (typeof telefono !== 'string' || !telefono.trim()) {
    throw crearError('El teléfono es obligatorio', 400);
  }
  const telefonoLimpio = telefono.trim();
  if (telefonoLimpio.length > 20) {
    throw crearError('El teléfono no puede superar 20 caracteres', 400);
  }

  if (typeof correo !== 'string' || !correo.trim()) {
    throw crearError('El correo electrónico es obligatorio', 400);
  }
  const correoLimpio = correo.trim().toLowerCase();
  const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (correoLimpio.length > 150 || !regexCorreo.test(correoLimpio)) {
    throw crearError(
      'Debe ingresar un correo electrónico válido (máximo 150 caracteres)',
      400
    );
  }

  if (
    typeof password !== 'string' ||
    !password.trim() ||
    password.length < LONGITUD_MIN_PASSWORD
  ) {
    throw crearError(
      `La contraseña debe tener al menos ${LONGITUD_MIN_PASSWORD} caracteres`,
      400
    );
  }

  return {
    nombres: nombresLimpios,
    apellidos: apellidosLimpios,
    tipo_documento: tipoDocumentoLimpio,
    numero_documento: numeroDocumentoLimpio,
    telefono: telefonoLimpio,
    correo: correoLimpio,
    password,
  };
}

// Registra un cliente con rol Cliente pendiente de activación/verificación y sin barbería
async function registrarCliente(datos) {
  const datosValidados = validarDatosRegistroCliente(datos);
  const passwordHash = await bcrypt.hash(datosValidados.password, SALT_ROUNDS);

  let resultadoRegistro = null;
  let datosCorreo = null;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const rolCliente = await buscarRolPorNombre('Cliente', connection);
    if (!rolCliente) {
      throw crearError('No se encontró el rol "Cliente" en el sistema', 500);
    }

    const correoExistente = await authModel.buscarUsuarioPorCorreo(
      datosValidados.correo,
      connection
    );
    if (correoExistente) {
      throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
    }

    const documentoExistente = await authModel.buscarClientePorDocumento(
      datosValidados.tipo_documento,
      datosValidados.numero_documento,
      connection
    );
    if (documentoExistente) {
      throw crearError(
        'Ya existe un cliente registrado con ese tipo y número de documento',
        409
      );
    }

    const usuario = await authModel.crearUsuarioCliente(
      {
        id_rol: rolCliente.id_rol,
        nombres: datosValidados.nombres,
        apellidos: datosValidados.apellidos,
        correo: datosValidados.correo,
        password_hash: passwordHash,
        telefono: datosValidados.telefono,
      },
      connection
    );

    const cliente = await authModel.crearRegistroCliente(
      {
        id_usuario: usuario.id_usuario,
        tipo_documento: datosValidados.tipo_documento,
        numero_documento: datosValidados.numero_documento,
      },
      connection
    );

    // Reutiliza el flujo de tokens temporales de activación (uso único, 1 hora)
    const tokenPlano = generarTokenSeguro();
    const tokenHash = hashearToken(tokenPlano);
    await authModel.crearTokenTemporal(
      usuario.id_usuario,
      tokenHash,
      'activacion',
      connection
    );

    await connection.commit();

    datosCorreo = {
      para: usuario.correo,
      nombres: usuario.nombres,
      token: tokenPlano,
    };

    resultadoRegistro = {
      usuario: formatearUsuario(usuario),
      cliente,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      if (error.message.includes('correo')) {
        throw crearError('Ya existe una cuenta registrada con ese correo electrónico', 409);
      }
      if (error.message.includes('tipo_documento')) {
        throw crearError(
          'Ya existe un cliente registrado con ese tipo y número de documento',
          409
        );
      }
      throw crearError('Ya existe un registro duplicado para este cliente', 409);
    }

    throw error;
  } finally {
    connection.release();
  }

  // Envía (u omite si EMAIL_ENABLED=false) el correo de activación sin exponer el token en la API
  try {
    await enviarCorreoActivacion(datosCorreo);
  } catch (error) {
    console.error('Error al procesar el correo de activación:', error.message);
  }

  return resultadoRegistro;
}

// Activa una cuenta pendiente validando el token de un solo uso y guardando la contraseña si aplica
async function activarCuenta(token, password) {
  const tokenLimpio = token.trim();
  const tienePassword = password !== undefined && password !== null;

  if (tienePassword) {
    if (
      typeof password !== 'string' ||
      !password.trim() ||
      password.length < LONGITUD_MIN_PASSWORD
    ) {
      throw crearError(
        `La contraseña debe tener al menos ${LONGITUD_MIN_PASSWORD} caracteres`,
        400
      );
    }
  }

  const tokenHash = hashearToken(tokenLimpio);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const registro = await authModel.buscarTokenPorHashYTipo(
      tokenHash,
      'activacion',
      connection
    );
    if (!registro) {
      throw crearError('Token de activación inválido', 400);
    }

    if (registro.fecha_uso !== null) {
      throw crearError('El token de activación ya fue utilizado', 400);
    }

    if (Number(registro.expirado) === 1) {
      throw crearError('El token de activación ha expirado', 400);
    }

    if (!esCuentaPendienteActivacion(registro)) {
      throw crearError('La cuenta no está pendiente de activación', 409);
    }

    // Si la cuenta no tenía contraseña (ej. administrador pendiente), es obligatoria
    if (registro.password_hash === null && !tienePassword) {
      throw crearError(
        'Debe definir una contraseña para activar esta cuenta',
        400
      );
    }

    const nuevoPasswordHash = tienePassword
      ? await bcrypt.hash(password, SALT_ROUNDS)
      : null;

    await authModel.activarUsuario(registro.id_usuario, nuevoPasswordHash, connection);
    await authModel.marcarTokenUtilizado(registro.id_recuperacion, connection);

    await connection.commit();

    return formatearUsuario(registro);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Indica si la cuenta puede solicitar recuperación de contraseña
function puedeRecuperarPassword(usuario) {
  return (
    Number(usuario.estado) === 1 &&
    Number(usuario.correo_verificado) === 1 &&
    Boolean(usuario.password_hash)
  );
}

// Genera token de recuperación (1 hora), invalida previos y dispara el servicio de correo
async function solicitarRecuperacionPassword(correo) {
  const correoNormalizado = correo.trim().toLowerCase();
  const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!regexCorreo.test(correoNormalizado) || correoNormalizado.length > 150) {
    throw crearError('Debe ingresar un correo electrónico válido', 400);
  }

  let datosCorreo = null;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const usuario = await authModel.buscarUsuarioPorCorreo(correoNormalizado, connection);

    // No revela si el correo existe o si la cuenta no está habilitada
    if (usuario && puedeRecuperarPassword(usuario)) {
      await authModel.invalidarTokensPendientes(
        usuario.id_usuario,
        'recuperacion',
        connection
      );

      const tokenPlano = generarTokenSeguro();
      const tokenHash = hashearToken(tokenPlano);

      await authModel.crearTokenTemporal(
        usuario.id_usuario,
        tokenHash,
        'recuperacion',
        connection
      );

      datosCorreo = {
        para: usuario.correo,
        nombres: usuario.nombres,
        token: tokenPlano,
      };
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  if (datosCorreo) {
    try {
      await enviarCorreoRecuperacion(datosCorreo);
    } catch (error) {
      // Registra el fallo sin revelar en la respuesta si el correo existía
      console.error('Error al procesar el correo de recuperación:', error.message);
    }
  }
}

// Valida el token de recuperación, actualiza la contraseña y lo marca como utilizado
async function restablecerPassword(token, password) {
  const tokenLimpio = token.trim();

  if (!password.trim() || password.length < LONGITUD_MIN_PASSWORD) {
    throw crearError(
      `La contraseña debe tener al menos ${LONGITUD_MIN_PASSWORD} caracteres`,
      400
    );
  }

  const tokenHash = hashearToken(tokenLimpio);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const registro = await authModel.buscarTokenPorHashYTipo(
      tokenHash,
      'recuperacion',
      connection
    );
    if (!registro) {
      throw crearError('Token de recuperación inválido', 400);
    }

    if (registro.fecha_uso !== null) {
      throw crearError('El token de recuperación ya fue utilizado', 400);
    }

    if (Number(registro.expirado) === 1) {
      throw crearError('El token de recuperación ha expirado', 400);
    }

    if (!puedeRecuperarPassword(registro)) {
      throw crearError('La cuenta no está habilitada para restablecer la contraseña', 409);
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    await authModel.actualizarPasswordUsuario(registro.id_usuario, passwordHash, connection);
    await authModel.marcarTokenUtilizado(registro.id_recuperacion, connection);

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const CAMPOS_EDITABLES_PERFIL = new Set(['nombres', 'apellidos', 'telefono']);

// Valida y normaliza únicamente los campos permitidos para editar el perfil propio
function validarDatosPerfil(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del perfil son obligatorios', 400);
  }

  const camposNoPermitidos = Object.keys(datos).filter(
    (campo) => !CAMPOS_EDITABLES_PERFIL.has(campo)
  );
  if (camposNoPermitidos.length > 0) {
    throw crearError(
      `No está permitido modificar: ${camposNoPermitidos.join(', ')}. Solo se permite actualizar nombres, apellidos y telefono`,
      400
    );
  }

  const { nombres, apellidos, telefono } = datos;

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
    telefono: telefonoLimpio,
  };
}

// Actualiza únicamente nombres, apellidos y telefono del usuario autenticado
async function actualizarPerfil(idUsuario, datos) {
  const datosValidados = validarDatosPerfil(datos);
  const usuarioActualizado = await authModel.actualizarPerfilUsuario(
    idUsuario,
    datosValidados
  );

  if (!usuarioActualizado) {
    throw crearError('Usuario no encontrado', 404);
  }

  return formatearUsuario(usuarioActualizado);
}

module.exports = {
  iniciarSesion,
  validarEstadoYRol,
  formatearUsuario,
  esCuentaPendienteActivacion,
  registrarCliente,
  activarCuenta,
  puedeRecuperarPassword,
  solicitarRecuperacionPassword,
  restablecerPassword,
  actualizarPerfil,
};
