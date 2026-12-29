const express = require('express');
const empleadosController = require('../controllers/empleados.controller');
const horariosController = require('../controllers/horarios.controller');
const bloqueosController = require('../controllers/bloqueos.controller');
const { verificarToken, autorizarRoles } = require('../middlewares/auth.middleware');

const router = express.Router();

// El barbero/empleado autenticado puede consultar únicamente su propio horario laboral y bloqueos
router.get(
  '/mi-horario',
  verificarToken,
  autorizarRoles('Empleado'),
  horariosController.obtenerMiHorario
);
router.get(
  '/mis-bloqueos',
  verificarToken,
  autorizarRoles('Empleado'),
  bloqueosController.listarMisBloqueos
);

// Solo el administrador puede gestionar los empleados, horarios y bloqueos de su propia barbería
router.use(verificarToken, autorizarRoles('Administrador'));

router.post('/', empleadosController.registrar);
router.get('/', empleadosController.listar);
router.get('/:id', empleadosController.obtenerPorId);
router.put('/:id', empleadosController.actualizar);
router.patch('/:id/estado', empleadosController.cambiarEstado);

// Gestión de horarios laborales por día de la semana (DER V5: horarios_empleados)
router.post('/:id/horarios', horariosController.crear);
router.get('/:id/horarios', horariosController.listar);
router.put('/:id/horarios/:idHorario', horariosController.actualizar);
router.patch('/:id/horarios/:idHorario/estado', horariosController.cambiarEstado);
router.delete('/:id/horarios/:idHorario', horariosController.eliminar);

// Gestión de bloqueos temporales de horarios (DER V5: bloqueos_horarios)
router.post('/:id/bloqueos', bloqueosController.crear);
router.get('/:id/bloqueos', bloqueosController.listar);
router.patch('/:id/bloqueos/:idBloqueo/desactivar', bloqueosController.desactivar);

module.exports = router;
