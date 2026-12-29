const express = require('express');
const adminClientesController = require('../controllers/adminClientes.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Todas las rutas requieren autenticación y rol Administrador
router.use(verificarToken, autorizarRoles('Administrador'));

router.get('/', adminClientesController.listar);
router.get('/:id', adminClientesController.obtenerDetalle);
router.get('/:id/historial', adminClientesController.obtenerHistorial);
router.post('/', adminClientesController.registrar);
router.patch('/:id/estado', adminClientesController.cambiarEstado);

module.exports = router;
