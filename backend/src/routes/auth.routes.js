const express = require('express');
const authController = require('../controllers/auth.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

const router = express.Router();

// Inicio de sesión con correo y contraseña
router.post('/login', authController.login);

// Registro autónomo de clientes (sin vinculación inicial a barbería)
router.post('/registro-cliente', authController.registroCliente);

// Activación de cuenta pendiente mediante token de un solo uso
router.post('/activar-cuenta', authController.activarCuenta);

// Solicitud y restablecimiento de contraseña
router.post('/recuperar-password', authController.recuperarPassword);
router.post('/restablecer-password', authController.restablecerPassword);

// Consulta y edición del perfil del usuario autenticado (todos los roles)
router.get('/perfil', verificarToken, authController.obtenerPerfil);
router.put('/perfil', verificarToken, authController.actualizarPerfil);

module.exports = router;
