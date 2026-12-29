const pool = require('../config/db');
const barberiasModel = require('../models/barberias.model');
const suscripcionesModel = require('../models/suscripciones.model');
const { validarIdBarberia } = require('./barberias.service');

const VALOR_MENSUAL_COP = 50000;
const MAX_MESES_PAGO = 12;

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// Normaliza fecha_pago opcional a formato DATETIME de MySQL (YYYY-MM-DD HH:MM:SS)
function normalizarFechaPago(fechaPago) {
  if (fechaPago === undefined || fechaPago === null || fechaPago === '') {
    return null;
  }

  if (typeof fechaPago !== 'string') {
    throw crearError('La fecha de pago no es válida', 400);
  }

  const texto = fechaPago.trim();
  const matchFecha = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(texto);
  if (!matchFecha) {
    throw crearError(
      'La fecha de pago debe tener formato YYYY-MM-DD o YYYY-MM-DD HH:MM:SS',
      400
    );
  }

  const [, anio, mes, dia, hora = '00', minuto = '00', segundo = '00'] = matchFecha;
  const fechaValidacion = new Date(
    Number(anio),
    Number(mes) - 1,
    Number(dia),
    Number(hora),
    Number(minuto),
    Number(segundo)
  );

  // Verifica que no sea una fecha inexistente (ej. 2026-02-31)
  if (
    fechaValidacion.getFullYear() !== Number(anio) ||
    fechaValidacion.getMonth() !== Number(mes) - 1 ||
    fechaValidacion.getDate() !== Number(dia) ||
    fechaValidacion.getHours() !== Number(hora) ||
    fechaValidacion.getMinutes() !== Number(minuto) ||
    fechaValidacion.getSeconds() !== Number(segundo)
  ) {
    throw crearError('La fecha de pago no corresponde a una fecha válida', 400);
  }

  return `${anio}-${mes}-${dia} ${hora}:${minuto}:${segundo}`;
}

// Valida los datos del pago manual de suscripción
function validarDatosPago(datos) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw crearError('Los datos del pago son obligatorios', 400);
  }

  const { referencia_pago, fecha_pago, meses, valor } = datos;

  if (typeof referencia_pago !== 'string' || !referencia_pago.trim()) {
    throw crearError('La referencia de pago es obligatoria', 400);
  }
  const referenciaLimpia = referencia_pago.trim();
  if (referenciaLimpia.length > 100) {
    throw crearError('La referencia de pago no puede superar 100 caracteres', 400);
  }

  let mesesValidados = 1;
  if (meses !== undefined && meses !== null) {
    if (!Number.isInteger(meses) || meses < 1 || meses > MAX_MESES_PAGO) {
      throw crearError(
        `La cantidad de meses debe ser un número entero entre 1 y ${MAX_MESES_PAGO}`,
        400
      );
    }
    mesesValidados = meses;
  }

  const valorCalculado = mesesValidados * VALOR_MENSUAL_COP;

  // El precio es fijo en el servidor; si se envía valor, debe coincidir exactamente
  if (valor !== undefined && valor !== null) {
    const valorNumerico = Number(valor);
    if (!Number.isFinite(valorNumerico) || valorNumerico !== valorCalculado) {
      throw crearError(
        `El valor de la suscripción es fijo: $${VALOR_MENSUAL_COP.toLocaleString('es-CO')} COP por mes (esperado: $${valorCalculado.toLocaleString('es-CO')})`,
        400
      );
    }
  }

  const fechaPagoNormalizada = normalizarFechaPago(fecha_pago);

  return {
    referencia_pago: referenciaLimpia,
    fecha_pago: fechaPagoNormalizada,
    meses: mesesValidados,
    valor: valorCalculado,
  };
}

// Registra un pago manual o renovación y activa inicialmente la barbería si corresponde
async function registrarPagoSuscripcion(idParam, datos, idResponsable) {
  const idBarberia = validarIdBarberia(idParam);
  const datosPago = validarDatosPago(datos);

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

    const pagoDuplicado = await suscripcionesModel.buscarSuscripcionPorReferencia(
      datosPago.referencia_pago,
      connection
    );
    if (pagoDuplicado) {
      throw crearError('Ya existe un pago registrado con esa referencia', 409);
    }

    const totalPrevias = await suscripcionesModel.contarSuscripcionesPorBarberia(
      idBarberia,
      connection
    );
    const esPrimerPago = totalPrevias === 0;

    // Si hay un período vigente, encadena el nuevo período al vencimiento actual
    const periodoVigente = await suscripcionesModel.buscarUltimoPeriodoVigente(
      idBarberia,
      connection
    );

    const suscripcion = await suscripcionesModel.crearSuscripcion(
      {
        id_barberia: idBarberia,
        registrado_por: idResponsable,
        fecha_inicio_base: periodoVigente ? periodoVigente.fecha_vencimiento : null,
        meses: datosPago.meses,
        valor: datosPago.valor,
        fecha_pago: datosPago.fecha_pago,
        referencia_pago: datosPago.referencia_pago,
      },
      connection
    );

    let barberiaActivada = false;
    let estadoBarberia = Number(barberia.estado);

    // Activa inicialmente la barbería solo tras su primer pago y con administrador activo
    if (esPrimerPago && estadoBarberia === 0) {
      const tieneAdminActivo = await suscripcionesModel.tieneAdministradorPrincipalActivo(
        idBarberia,
        connection
      );
      if (tieneAdminActivo) {
        await suscripcionesModel.activarBarberia(idBarberia, connection);
        barberiaActivada = true;
        estadoBarberia = 1;
      }
    }

    await connection.commit();

    return {
      barberia: {
        id_barberia: barberia.id_barberia,
        nombre: barberia.nombre,
        estado: estadoBarberia,
        activada_en_este_pago: barberiaActivada,
      },
      renovacion: Boolean(periodoVigente),
      suscripcion,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Consulta el historial y la vigencia actual calculada por fechas
async function obtenerHistorialSuscripciones(idParam) {
  const idBarberia = validarIdBarberia(idParam);
  const barberia = await barberiasModel.buscarBarberiaPorId(idBarberia);

  if (!barberia) {
    throw crearError('Barbería no encontrada', 404);
  }

  const historial = await suscripcionesModel.listarHistorialPorBarberia(idBarberia);
  const activasVigentes = historial.filter(
    (s) => s.estado === 'activa' && (s.estado_vigencia === 'vigente' || s.estado_vigencia === 'programada')
  );

  // El historial viene ordenado por fecha_vencimiento DESC
  const fechaVencimientoActual =
    activasVigentes.length > 0 ? activasVigentes[0].fecha_vencimiento : null;

  return {
    barberia: {
      id_barberia: barberia.id_barberia,
      nombre: barberia.nombre,
      estado: barberia.estado,
    },
    suscripcion_vigente: activasVigentes.length > 0,
    fecha_vencimiento_actual: fechaVencimientoActual,
    valor_mensual_cop: VALOR_MENSUAL_COP,
    historial,
  };
}

module.exports = {
  registrarPagoSuscripcion,
  obtenerHistorialSuscripciones,
};
