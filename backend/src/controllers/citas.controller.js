const citasService = require('../services/citas.service');
const { manejarError } = require('./empleados.controller');

// Controlador para GET /api/citas/disponibilidad
async function consultarDisponibilidad(req, res) {
  try {
    const resultado = await citasService.consultarDisponibilidad(
      req.usuario,
      req.query
    );

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar la disponibilidad de horarios'
    );
  }
}

// Controlador para POST /api/citas
async function crear(req, res) {
  try {
    const cita = await citasService.crearCita(req.usuario, req.body);

    return res.status(201).json({
      ok: true,
      mensaje:
        'Cita registrada correctamente en estado pendiente, sujeta a confirmación manual',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al registrar la cita');
  }
}

// Controlador para GET /api/citas
async function listar(req, res) {
  try {
    const resultado = await citasService.listarCitas(req.usuario, req.query);

    return res.status(200).json({
      ok: true,
      ...resultado,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al listar las citas');
  }
}

// Controlador para GET /api/citas/:id
async function obtenerPorId(req, res) {
  try {
    const cita = await citasService.obtenerCitaPorId(req.usuario, req.params.id);

    return res.status(200).json({
      ok: true,
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al consultar el detalle de la cita');
  }
}

// Controlador para PATCH /api/citas/:id/confirmar
async function confirmar(req, res) {
  try {
    const cita = await citasService.resolverCitaPendiente(
      req.usuario,
      req.params.id,
      'confirmada',
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Cita confirmada correctamente',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al confirmar la cita');
  }
}

// Controlador para PATCH /api/citas/:id/rechazar
async function rechazar(req, res) {
  try {
    const cita = await citasService.resolverCitaPendiente(
      req.usuario,
      req.params.id,
      'rechazada',
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Cita rechazada correctamente y horario liberado',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al rechazar la cita');
  }
}

// Controlador para PATCH /api/citas/:id/reagendar
async function reagendar(req, res) {
  try {
    const cita = await citasService.reagendarCita(
      req.usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Cita reagendada correctamente',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al reagendar la cita');
  }
}

// Controlador para PATCH /api/citas/:id/cancelar
async function cancelar(req, res) {
  try {
    const cita = await citasService.cancelarCita(
      req.usuario,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Cita cancelada correctamente y horario liberado',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al cancelar la cita');
  }
}

// Controlador para PATCH /api/citas/:id/completar
async function completar(req, res) {
  try {
    const cita = await citasService.cerrarCitaConfirmada(
      req.usuario,
      req.params.id,
      'completada',
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje:
        'Cita completada correctamente y disponible para registrar su venta en M7',
      cita,
    });
  } catch (error) {
    return manejarError(res, error, 'Error interno al completar la cita');
  }
}

// Controlador para PATCH /api/citas/:id/no-asistio
async function marcarNoAsistio(req, res) {
  try {
    const cita = await citasService.cerrarCitaConfirmada(
      req.usuario,
      req.params.id,
      'no_asistio',
      req.body
    );

    return res.status(200).json({
      ok: true,
      mensaje: 'Cita marcada como no_asistio correctamente',
      cita,
    });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al registrar la inasistencia de la cita'
    );
  }
}

module.exports = {
  consultarDisponibilidad,
  crear,
  listar,
  obtenerPorId,
  confirmar,
  rechazar,
  reagendar,
  cancelar,
  completar,
  marcarNoAsistio,
};
