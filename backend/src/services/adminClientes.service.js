const pool = require('../config/db');
const authModel = require('../models/auth.model');
const barberiasModel = require('../models/barberias.model');
const clientesModel = require('../models/clientes.model');
const adminClientesModel = require('../models/adminClientes.model');
const { validarBarberiaOperativa } = require('./barberias.service');
const { formatearUsuario } = require('./auth.service');
const { generarTokenSeguro, hashearToken } = require('../utils/token');
const { enviarCorreoActivacion } = require('./email.service');

const ESTADOS_VINCULO_VALIDOS = new Set(['activa', 'desvinculada', 'bloqueada']);

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

function validarIdCliente(idParam) {
  if (typeof idParam !== 'string' || !/^\d+$/.test(idParam)) {
    throw crearError('El ID del cliente no es válido', 400);
  }

  const id = Number(idParam);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw crearError('El ID del cliente no es válido', 400);
  }

  return id;
}

// Obtiene la barbería asignada activamente al administrador autenticado
async function obtenerBarberiaDeAdmin(idUsuarioAdmin, connection = pool) {
  const vinculo = await barberiasModel.buscarBarberiaActivaPorUsuario(
    idUsuarioAdmin,
    connection
  );

  if (!vinculo) {
    throw crearError(
      'El administrador no tiene una barbería vinculada activamente',
      403
    );
  }

  return vinculo;
}

// Valida los datos permitidos para que el administrador registre un cliente nuevo (sin contraseña ni rol)
function validarDatosNuevoClienteAdmin(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del cliente son obligatorios', 400);
  }

  const {
    nombres,
    apellidos,
    tipo_documento,
    numero_documento,
    telefono,
    correo,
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

  return {
    nombres: nombresLimpios,
    apellidos: apellidosLimpios,
    tipo_documento: tipoDocumentoLimpio,
    numero_documento: numeroDocumentoLimpio,
    telefono: telefonoLimpio,
    correo: correoLimpio,
  };
}

// Lista y busca clientes vinculados a la barbería del administrador autenticado
async function listarClientesBarberia(idUsuarioAdmin, { buscar, estado } = {}) {
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  let buscarLimpio = null;
  if (typeof buscar === 'string' && buscar.trim()) {
    buscarLimpio = buscar.trim();
  }

  let estadoLimpio = null;
  if (typeof estado === 'string' && estado.trim()) {
    estadoLimpio = estado.trim().toLowerCase();
    if (!ESTADOS_VINCULO_VALIDOS.has(estadoLimpio)) {
      throw crearError(
        'El estado de filtro debe ser activa, desvinculada o bloqueada',
        400
      );
    }
  }

  const clientes = await adminClientesModel.listarClientesPorBarberia(
    barberiaAdmin.id_barberia,
    { buscar: buscarLimpio, estado: estadoLimpio }
  );

  return {
    barberia: {
      id_barberia: barberiaAdmin.id_barberia,
      nombre: barberiaAdmin.nombre,
    },
    clientes,
  };
}

// Consulta un cliente de la barbería del administrador junto con sus hijos y estado de vínculo
async function obtenerDetalleClienteBarberia(idUsuarioAdmin, idParam) {
  const idCliente = validarIdCliente(idParam);
  const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin);

  const registro = await adminClientesModel.buscarDetalleClienteEnBarberia(
    barberiaAdmin.id_barberia,
    idCliente
  );
  if (!registro) {
    throw crearError('Cliente no encontrado en esta barbería', 404);
  }

  const hijos = await clientesModel.listarHijosPorCliente(idCliente);

  return {
    cliente: {
      id_cliente: registro.id_cliente,
      id_usuario: registro.id_usuario,
      nombres: registro.nombres,
      apellidos: registro.apellidos,
      correo: registro.correo,
      telefono: registro.telefono,
      tipo_documento: registro.tipo_documento,
      numero_documento: registro.numero_documento,
      fecha_registro: registro.cliente_fecha_registro,
      usuario_estado: registro.usuario_estado,
      correo_verificado: registro.correo_verificado,
    },
    vinculacion: {
      id_cliente_barberia: registro.id_cliente_barberia,
      id_barberia: registro.id_barberia,
      estado: registro.vinculo_estado,
      fecha_vinculacion: registro.fecha_vinculacion,
      fecha_desvinculacion: registro.fecha_desvinculacion,
      motivo_desvinculacion: registro.motivo_desvinculacion,
    },
    hijos,
  };
}

// Registra un cliente nuevo pendiente de activación y lo vincula a la barbería del administrador
async function registrarClienteDesdeAdmin(idUsuarioAdmin, datos) {
  const datosValidados = validarDatosNuevoClienteAdmin(datos);

  let resultado = null;
  let datosCorreo = null;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);
    await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

    // Si ya existe cuenta o documento, no duplica ni vincula sin autorización del cliente
    const correoExistente = await authModel.buscarUsuarioPorCorreo(
      datosValidados.correo,
      connection
    );
    if (correoExistente) {
      throw crearError(
        'Ya existe una cuenta registrada con ese correo electrónico. El cliente debe autorizar la vinculación usando el código de la barbería',
        409
      );
    }

    const documentoExistente = await authModel.buscarClientePorDocumento(
      datosValidados.tipo_documento,
      datosValidados.numero_documento,
      connection
    );
    if (documentoExistente) {
      throw crearError(
        'Ya existe un cliente registrado con ese documento. El cliente debe autorizar la vinculación usando el código de la barbería',
        409
      );
    }

    const rolCliente = await barberiasModel.buscarRolPorNombre('Cliente', connection);
    if (!rolCliente) {
      throw crearError('No se encontró el rol "Cliente" en el sistema', 500);
    }

    // Cuenta pendiente sin contraseña: el cliente la definirá al activar su cuenta
    const usuario = await authModel.crearUsuarioCliente(
      {
        id_rol: rolCliente.id_rol,
        nombres: datosValidados.nombres,
        apellidos: datosValidados.apellidos,
        correo: datosValidados.correo,
        password_hash: null,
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

    const vinculacion = await clientesModel.crearVinculoClienteBarberia(
      {
        id_cliente: cliente.id_cliente,
        id_barberia: barberiaAdmin.id_barberia,
      },
      connection
    );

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

    resultado = {
      usuario: formatearUsuario(usuario),
      cliente,
      vinculacion,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY') {
      throw crearError(
        'Ya existe una cuenta registrada con esos datos. El cliente debe autorizar la vinculación usando el código de la barbería',
        409
      );
    }

    throw error;
  } finally {
    connection.release();
  }

  try {
    await enviarCorreoActivacion(datosCorreo);
  } catch (error) {
    console.error('Error al procesar el correo de activación:', error.message);
  }

  return resultado;
}

// Desactiva ('bloqueada') o reactiva ('activa') el vínculo del cliente dentro de la barbería del admin
async function cambiarEstadoClienteBarberia(idUsuarioAdmin, idParam, datos) {
  const idCliente = validarIdCliente(idParam);

  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Debe indicar el nuevo estado de vinculación', 400);
  }

  const { estado, motivo } = datos;
  if (estado !== 'activa' && estado !== 'bloqueada') {
    throw crearError('El estado debe ser "activa" o "bloqueada"', 400);
  }

  let motivoLimpio = 'Desactivado por el administrador de la barbería';
  if (motivo !== undefined && motivo !== null) {
    if (typeof motivo !== 'string') {
      throw crearError('El motivo no es válido', 400);
    }
    const recortado = motivo.trim();
    if (recortado.length > 255) {
      throw crearError('El motivo no puede superar 255 caracteres', 400);
    }
    if (recortado) {
      motivoLimpio = recortado;
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const barberiaAdmin = await obtenerBarberiaDeAdmin(idUsuarioAdmin, connection);

    const registro = await adminClientesModel.buscarDetalleClienteEnBarberia(
      barberiaAdmin.id_barberia,
      idCliente,
      connection,
      true
    );
    if (!registro) {
      throw crearError('Cliente no encontrado en esta barbería', 404);
    }

    let citasCanceladas = 0;
    let vinculacion;

    if (estado === 'bloqueada') {
      if (registro.vinculo_estado === 'bloqueada') {
        throw crearError('El cliente ya se encuentra desactivado en esta barbería', 409);
      }

      // Cancela citas activas del cliente y sus hijos solo en esta barbería
      citasCanceladas = await clientesModel.cancelarCitasActivasPorVinculo(
        {
          id_cliente_barberia: registro.id_cliente_barberia,
          id_cliente: idCliente,
          id_usuario: idUsuarioAdmin,
          motivo: 'Cancelada por desactivación del cliente en la barbería',
        },
        connection
      );

      vinculacion = await adminClientesModel.desactivarVinculoPorAdmin(
        {
          id_cliente_barberia: registro.id_cliente_barberia,
          motivo: motivoLimpio,
        },
        connection
      );
    } else {
      // Reactivar exige barbería operativa y que el cliente no tenga otro vínculo activo
      await validarBarberiaOperativa(barberiaAdmin.id_barberia, connection);

      if (registro.vinculo_estado === 'activa') {
        throw crearError('El cliente ya se encuentra activo en esta barbería', 409);
      }

      const vinculoActivoOtro = await clientesModel.buscarVinculoActivoPorCliente(
        idCliente,
        connection,
        true
      );
      if (vinculoActivoOtro) {
        throw crearError(
          'No se puede reactivar el cliente porque se encuentra vinculado activamente a otra barbería',
          409
        );
      }

      vinculacion = await clientesModel.reactivarVinculoClienteBarberia(
        registro.id_cliente_barberia,
        connection
      );
    }

    await connection.commit();

    return {
      citas_canceladas: citasCanceladas,
      vinculacion,
    };
  } catch (error) {
    await connection.rollback();

    if (error.code === 'ER_DUP_ENTRY' && error.message.includes('cliente_activo')) {
      throw crearError(
        'No se puede reactivar el cliente porque se encuentra vinculado activamente a otra barbería',
        409
      );
    }

    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  listarClientesBarberia,
  obtenerDetalleClienteBarberia,
  registrarClienteDesdeAdmin,
  cambiarEstadoClienteBarberia,
};
