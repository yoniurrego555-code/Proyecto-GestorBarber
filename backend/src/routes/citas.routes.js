const express = require('express');
const citasController = require('../controllers/citas.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Consulta de disponibilidad de horarios (Cliente, Administrador y Empleado/Barbero)
router.get(
  '/disponibilidad',
  verificarToken,
  autorizarRoles('Cliente', 'Administrador', 'Empleado'),
  citasController.consultarDisponibilidad
);

// Listado y consulta de detalle según rol (Administrador, Barbero o Cliente)
router.get(
  '/',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado', 'Cliente'),
  citasController.listar
);
router.get(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado', 'Cliente'),
  citasController.obtenerPorId
);

// Creación de citas (Cliente, Administrador o Barbero autorizado)
router.post(
  '/',
  verificarToken,
  autorizarRoles('Cliente', 'Administrador', 'Empleado'),
  citasController.crear
);

// Confirmación y rechazo de citas pendientes (Administrador o Barbero autorizado)
router.patch(
  '/:id/confirmar',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  citasController.confirmar
);
router.patch(
  '/:id/rechazar',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  citasController.rechazar
);

// Reagendamiento directo de citas pendientes o confirmadas (Cliente, Administrador o Barbero)
router.patch(
  '/:id/reagendar',
  verificarToken,
  autorizarRoles('Cliente', 'Administrador', 'Empleado'),
  citasController.reagendar
);

// Cancelación lógica de citas pendientes o confirmadas (Cliente, Administrador o Barbero)
router.patch(
  '/:id/cancelar',
  verificarToken,
  autorizarRoles('Cliente', 'Administrador', 'Empleado'),
  citasController.cancelar
);

// Finalización y registro de inasistencias de citas confirmadas (Administrador o Barbero)
router.patch(
  '/:id/completar',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  citasController.completar
);
router.patch(
  '/:id/no-asistio',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  citasController.marcarNoAsistio
);

module.exports = router;
