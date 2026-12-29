const express = require('express');
const productosController = require('../controllers/productos.controller');
const movimientosController = require('../controllers/movimientos.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Movimientos de inventario (solo Administrador; declarado antes de /:id)
router.post(
  '/movimientos',
  verificarToken,
  autorizarRoles('Administrador'),
  movimientosController.registrar
);
router.get(
  '/movimientos',
  verificarToken,
  autorizarRoles('Administrador'),
  movimientosController.listar
);

// Consulta permitida únicamente para Administrador y Empleado (los clientes no tienen acceso)
router.get(
  '/',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  productosController.listar
);
router.get(
  '/:id/movimientos',
  verificarToken,
  autorizarRoles('Administrador'),
  movimientosController.listar
);
router.get(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado'),
  productosController.obtenerPorId
);

// Gestión del inventario exclusiva del Administrador de la barbería
router.post(
  '/',
  verificarToken,
  autorizarRoles('Administrador'),
  productosController.registrar
);
router.put(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador'),
  productosController.actualizar
);
router.patch(
  '/:id/estado',
  verificarToken,
  autorizarRoles('Administrador'),
  productosController.cambiarEstado
);

module.exports = router;
