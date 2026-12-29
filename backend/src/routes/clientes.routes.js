const express = require('express');
const clientesController = require('../controllers/clientes.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// Todas las rutas requieren un usuario autenticado, activo y con rol Cliente
router.use(verificarToken, autorizarRoles('Cliente'));

router.get('/barberia/consultar', clientesController.consultarBarberia);
router.post('/barberia/vincular', clientesController.vincularBarberia);
router.post('/barberia/desvincular', clientesController.desvincularBarberia);

// Gestión de hijos menores de edad asociados al titular autenticado
router.post('/hijos', clientesController.registrarHijo);
router.get('/hijos', clientesController.listarHijos);
router.get('/hijos/:id', clientesController.obtenerHijo);
router.put('/hijos/:id', clientesController.editarHijo);
router.patch('/hijos/:id/estado', clientesController.cambiarEstadoHijo);

// Historial de citas (solo lectura, incluye hijos y barberías anteriores)
router.get('/historial', clientesController.obtenerHistorial);

module.exports = router;
