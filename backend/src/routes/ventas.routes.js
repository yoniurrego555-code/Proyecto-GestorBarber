const express = require('express');
const ventasController = require('../controllers/ventas.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Registro de ventas permitido para Administrador y Barbero autorizado (no Clientes)
router.post(
  '/',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  ventasController.registrar
);

// Listado y consulta de ventas (Administrador: toda su barbería; Barbero: sus ventas)
router.get(
  '/',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  ventasController.listar
);
router.get(
  '/:id/comprobante',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  ventasController.obtenerComprobante
);
router.get(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  ventasController.obtenerPorId
);

// Anulación de ventas exclusiva del Administrador de la barbería
router.patch(
  '/:id/anular',
  verificarToken,
  autorizarRoles('Administrador'),
  ventasController.anular
);

module.exports = router;
