const express = require('express');
const reportesController = require('../controllers/reportes.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Exclusivos del Superadministrador (métricas globales de GestorBarber)
router.get(
  '/superadmin/dashboard',
  verificarToken,
  autorizarRoles('Superadministrador'),
  reportesController.dashboardSuperadmin
);
router.get(
  '/superadmin/pagos',
  verificarToken,
  autorizarRoles('Superadministrador'),
  reportesController.pagosSuperadmin
);

// Exclusivos del Administrador
router.get(
  '/dashboard',
  verificarToken,
  autorizarRoles('Administrador'),
  reportesController.dashboard
);
router.get(
  '/inventario',
  verificarToken,
  autorizarRoles('Administrador'),
  reportesController.inventario
);

// Administrador (su barbería) y Barbero (únicamente su propia actividad)
router.get(
  '/ventas',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  reportesController.ventas
);
router.get(
  '/citas',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  reportesController.citas
);
router.get(
  '/empleados',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  reportesController.empleados
);

module.exports = router;
