const express = require('express');
const barberiasController = require('../controllers/barberias.controller');
const suscripcionesController = require('../controllers/suscripciones.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Todas las rutas de barberías requieren autenticación JWT
router.use(verificarToken);

// Permite regenerar el código al Superadministrador o al Administrador de esa barbería
router.patch(
  '/:id/codigo',
  autorizarRoles('Superadministrador', 'Administrador'),
  barberiasController.regenerarCodigo
);

// El resto de las operaciones son exclusivas del Superadministrador
router.use(autorizarRoles('Superadministrador'));

router.post('/', barberiasController.crear);
router.get('/', barberiasController.listar);
router.get('/:id', barberiasController.obtenerPorId);
router.put('/:id', barberiasController.actualizar);
router.patch('/:id/estado', barberiasController.cambiarEstado);
router.post('/:id/administrador', barberiasController.registrarAdministrador);
router.post(
  '/:id/administrador/reemplazo',
  barberiasController.iniciarReemplazoAdmin
);
router.post(
  '/:id/administrador/reemplazo/confirmar',
  barberiasController.confirmarReemplazoAdmin
);
router.post('/:id/suscripciones', suscripcionesController.registrar);
router.get('/:id/suscripciones', suscripcionesController.listar);

module.exports = router;
