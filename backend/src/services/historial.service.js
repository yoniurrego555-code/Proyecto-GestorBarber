const historialModel = require('../models/historial.model');
const clientesModel = require('../models/clientes.model');
const barberiasModel = require('../models/barberias.model');
const adminClientesModel = require('../models/adminClientes.model');

const ESTADOS_CITA_VALIDOS = new Set([
  'pendiente',
  'confirmada',
  'completada',
  'cancelada',
  'rechazada',
  'no_asistio',
]);

function crearError(mensaje, status) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

function validarFechaFiltro(valor, nombreCampo) {
  if (valor === undefined || valor === null || valor === '') {
    return null;
  }

  if (typeof valor !== 'string') {
    throw crearError(`El filtro ${nombreCampo} no es válido`, 400);
  }

  const texto = valor.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    throw crearError(`El filtro ${nombreCampo} debe tener formato YYYY-MM-DD`, 400);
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
    throw crearError(`El filtro ${nombreCampo} no corresponde a una fecha válida`, 400);
  }

  return texto;
}

// Valida filtros opcionales de rango de fechas y estado de cita
function validarFiltrosHistorial({ fecha_desde, fecha_hasta, estado } = {}) {
  const fechaDesde = validarFechaFiltro(fecha_desde, 'fecha_desde');
  const fechaHasta = validarFechaFiltro(fecha_hasta, 'fecha_hasta');

  if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
    throw crearError('fecha_desde no puede ser mayor que fecha_hasta', 400);
  }

  let estadoLimpio = null;
  if (estado !== undefined && estado !== null && estado !== '') {
    if (typeof estado !== 'string') {
      throw crearError('El filtro estado no es válido', 400);
    }
    estadoLimpio = estado.trim().toLowerCase();
    if (!ESTADOS_CITA_VALIDOS.has(estadoLimpio)) {
      throw crearError(
        'El estado debe ser pendiente, confirmada, completada, cancelada, rechazada o no_asistio',
        400
      );
    }
  }

  return { fechaDesde, fechaHasta, estado: estadoLimpio };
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

// Historial completo del cliente autenticado y sus hijos (incluye barberías anteriores)
async function obtenerHistorialCliente(idUsuario, query) {
  const filtros = validarFiltrosHistorial(query);
  const cliente = await clientesModel.buscarClientePorUsuarioId(idUsuario);

  if (!cliente) {
    throw crearError('No se encontró un perfil de cliente para este usuario', 404);
  }

  const historial = await historialModel.consultarHistorialCitas({
    idCliente: cliente.id_cliente,
    idBarberia: null,
    ...filtros,
  });

  return historial;
}

// Historial de un cliente visible únicamente para el administrador de su propia barbería
async function obtenerHistorialClienteParaAdmin(idUsuarioAdmin, idParam, query) {
  const idCliente = validarIdCliente(idParam);
  const filtros = validarFiltrosHistorial(query);

  const barberiaAdmin = await barberiasModel.buscarBarberiaActivaPorUsuario(idUsuarioAdmin);
  if (!barberiaAdmin) {
    throw crearError(
      'El administrador no tiene una barbería vinculada activamente',
      403
    );
  }

  // Conserva acceso aunque el vínculo esté desvinculada o bloqueada, pero nunca de otras barberías
  const registro = await adminClientesModel.buscarDetalleClienteEnBarberia(
    barberiaAdmin.id_barberia,
    idCliente
  );
  if (!registro) {
    throw crearError('Cliente no encontrado en esta barbería', 404);
  }

  const historial = await historialModel.consultarHistorialCitas({
    idCliente,
    idBarberia: barberiaAdmin.id_barberia,
    ...filtros,
  });

  return {
    barberia: {
      id_barberia: barberiaAdmin.id_barberia,
      nombre: barberiaAdmin.nombre,
    },
    cliente: {
      id_cliente: registro.id_cliente,
      nombres: registro.nombres,
      apellidos: registro.apellidos,
      estado_vinculacion: registro.vinculo_estado,
    },
    historial,
  };
}

module.exports = {
  ESTADOS_CITA_VALIDOS,
  validarFiltrosHistorial,
  obtenerHistorialCliente,
  obtenerHistorialClienteParaAdmin,
};
