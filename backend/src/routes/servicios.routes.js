const express = require('express');
const serviciosController = require('../controllers/servicios.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Consulta permitida para Administrador, Empleado (barbero) y Cliente vinculado (solo activos)
router.get(
  '/',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado', 'Cliente'),
  serviciosController.listar
);
router.get(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador', 'Empleado', 'Cliente'),
  serviciosController.obtenerPorId
);

// Gestión del catálogo exclusiva del Administrador de la barbería
router.post(
  '/',
  verificarToken,
  autorizarRoles('Administrador'),
  serviciosController.registrar
);
router.put(
  '/:id',
  verificarToken,
  autorizarRoles('Administrador'),
  serviciosController.actualizar
);
router.patch(
  '/:id/estado',
  verificarToken,
  autorizarRoles('Administrador'),
  serviciosController.cambiarEstado
);

module.exports = router;
