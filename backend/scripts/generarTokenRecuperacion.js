const path = require('path');
const readline = require('readline');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const pool = require('../src/config/db');
const authModel = require('../src/models/auth.model');
const { puedeRecuperarPassword } = require('../src/services/auth.service');
const { generarTokenSeguro, hashearToken } = require('../src/utils/token');

function preguntarCorreo() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question('Correo del usuario para recuperación de contraseña: ', (respuesta) => {
      rl.close();
      resolve(respuesta.trim().toLowerCase());
    });
  });
}

function obtenerCorreoDesdeArgumentos() {
  const argumento = process.argv.find((arg) => arg.startsWith('--correo='));
  if (!argumento) return null;
  return argumento.slice('--correo='.length).trim().toLowerCase();
}

async function generarTokenRecuperacion() {
  let connection;

  try {
    console.log('=== Generador local de token de recuperación (solo desarrollo) ===\n');

    const correo = obtenerCorreoDesdeArgumentos() || (await preguntarCorreo());
    if (!correo) {
      console.error('Debe indicar un correo electrónico.');
      process.exitCode = 1;
      return;
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const usuario = await authModel.buscarUsuarioPorCorreo(correo, connection);
    if (!usuario) {
      await connection.rollback();
      console.error('No se encontró un usuario registrado con ese correo electrónico.');
      process.exitCode = 1;
      return;
    }

    if (!puedeRecuperarPassword(usuario)) {
      await connection.rollback();
      console.error('La cuenta indicada no está habilitada para recuperación de contraseña.');
      process.exitCode = 1;
      return;
    }

    // Invalida tokens de recuperación previos que aún no hayan sido utilizados
    await authModel.invalidarTokensPendientes(
      usuario.id_usuario,
      'recuperacion',
      connection
    );

    const tokenPlano = generarTokenSeguro();
    const tokenHash = hashearToken(tokenPlano);

    const registro = await authModel.crearTokenTemporal(
      usuario.id_usuario,
      tokenHash,
      'recuperacion',
      connection
    );

    await connection.commit();

    console.log('\nToken de recuperación generado correctamente.');
    console.log(`Usuario: ${usuario.nombres} ${usuario.apellidos} (${usuario.rol})`);
    console.log(`Correo: ${usuario.correo}`);
    console.log(`Expira: ${registro.fecha_expiracion}`);
    console.log('\nToken (uso único, válido por 1 hora):');
    console.log(tokenPlano);
    console.log('\nNota: en la base de datos solo se almacenó su hash SHA-256.');
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    console.error('Error al generar el token de recuperación:', error.message);
    process.exitCode = 1;
  } finally {
    if (connection) {
      connection.release();
    }
    await pool.end();
  }
}

generarTokenRecuperacion();
