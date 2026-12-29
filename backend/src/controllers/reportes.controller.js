const reportesService = require('../services/reportes.service');
const { manejarError } = require('./empleados.controller');

// GET /api/reportes/dashboard
async function dashboard(req, res) {
  try {
    const reporte = await reportesService.obtenerDashboard(
      req.usuario.id_usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar los indicadores del dashboard'
    );
  }
}

// GET /api/reportes/ventas
async function ventas(req, res) {
  try {
    const reporte = await reportesService.obtenerReporteVentas(
      req.usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al generar el reporte de ventas'
    );
  }
}

// GET /api/reportes/citas
async function citas(req, res) {
  try {
    const reporte = await reportesService.obtenerReporteCitas(
      req.usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al generar el reporte de citas'
    );
  }
}

// GET /api/reportes/inventario
async function inventario(req, res) {
  try {
    const reporte = await reportesService.obtenerReporteInventario(
      req.usuario.id_usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al generar el reporte de inventario'
    );
  }
}

// GET /api/reportes/empleados
async function empleados(req, res) {
  try {
    const reporte = await reportesService.obtenerReporteEmpleados(
      req.usuario,
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al generar el reporte de empleados'
    );
  }
}

// GET /api/reportes/superadmin/dashboard
async function dashboardSuperadmin(req, res) {
  try {
    const reporte = await reportesService.obtenerDashboardSuperadmin(req.query);
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar el dashboard del superadministrador'
    );
  }
}

// GET /api/reportes/superadmin/pagos
async function pagosSuperadmin(req, res) {
  try {
    const reporte = await reportesService.obtenerHistorialPagosSuperadmin(
      req.query
    );
    return res.status(200).json({ ok: true, ...reporte });
  } catch (error) {
    return manejarError(
      res,
      error,
      'Error interno al consultar el historial de pagos de suscripciones'
    );
  }
}

module.exports = {
  dashboard,
  ventas,
  citas,
  inventario,
  empleados,
  dashboardSuperadmin,
  pagosSuperadmin,
};
