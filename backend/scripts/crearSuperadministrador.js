const path = require('path');
const readline = require('readline');
const bcrypt = require('bcrypt');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const pool = require('../src/config/db');

const NOMBRE_ROL_SUPERADMIN = 'Superadministrador';
const SALT_ROUNDS = 10;
const LONGITUD_MIN_PASSWORD = 8;

let rlCerrado = false;
let cerrandoPorCancelacion = false;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function cerrarReadline() {
  if (!rlCerrado) {
    rlCerrado = true;
    rl.close();
  }
}

rl.on('SIGINT', async () => {
  if (cerrandoPorCancelacion) return;
  cerrandoPorCancelacion = true;
  process.stdout.write('\nOperación cancelada por el usuario.\n');
  cerrarReadline();
  try {
    await pool.end();
  } finally {
    process.exit(130);
  }
});

function preguntarTexto(etiqueta) {
  return new Promise((resolve) => {
    rl.question(etiqueta, (respuesta) => resolve(respuesta.trim()));
  });
}

// Lee la contraseña en modo raw desde stdin para ocultar caracteres en Windows PowerShell
function preguntarPassword(etiqueta) {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error('La entrada oculta de contraseña requiere una terminal interactiva.')
    );
  }

  return new Promise((resolve, reject) => {
    let password = '';
    const rawPrevio = process.stdin.isRaw;

    function limpiar() {
      process.stdin.removeListener('data', alRecibirDatos);
      process.stdin.setRawMode(Boolean(rawPrevio));
      process.stdin.pause();
    }

    function alRecibirDatos(chunk) {
      const texto = chunk.toString('utf8');

      // Ignora secuencias de escape (flechas, teclas de función, etc.)
      if (texto.startsWith('\u001b')) {
        return;
      }

      for (const caracter of texto) {
        if (caracter === '\r' || caracter === '\n') {
          limpiar();
          process.stdout.write('\n');
          resolve(password);
          return;
        }

        // Ctrl+C en modo raw llega como carácter \u0003
        if (caracter === '\u0003') {
          limpiar();
          const errorCancelado = new Error('Operación cancelada por el usuario.');
          errorCancelado.cancelado = true;
          reject(errorCancelado);
          return;
        }

        // Retroceso (Backspace en Windows \u0008 o Unix \x7f)
        if (caracter === '\u0008' || caracter === '\u007f') {
          password = password.slice(0, -1);
          continue;
        }

        // Ignora otros caracteres de control no imprimibles
        if (caracter.charCodeAt(0) < 32) {
          continue;
        }

        password += caracter;
      }
    }

    process.stdout.write(etiqueta);
    process.stdin.setEncoding('utf8');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', alRecibirDatos);
  });
}

function validarDatos({ nombres, apellidos, correo, telefono, password, confirmarPassword }) {
  if (!nombres || nombres.length > 80) {
    return 'Los nombres son obligatorios y no pueden superar 80 caracteres.';
  }

  if (!apellidos || apellidos.length > 80) {
    return 'Los apellidos son obligatorios y no pueden superar 80 caracteres.';
  }

  const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!correo || correo.length > 150 || !regexCorreo.test(correo)) {
    return 'Debe ingresar un correo electrónico válido (máximo 150 caracteres).';
  }

  if (!telefono || telefono.length > 20) {
    return 'El teléfono es obligatorio y no puede superar 20 caracteres.';
  }

  if (!password || !password.trim() || !confirmarPassword || !confirmarPassword.trim()) {
    return 'Debe ingresar y confirmar la contraseña (no pueden estar vacías).';
  }

  if (password.length < LONGITUD_MIN_PASSWORD) {
    return `La contraseña debe tener al menos ${LONGITUD_MIN_PASSWORD} caracteres.`;
  }

  if (password !== confirmarPassword) {
    return 'Las contraseñas no coinciden.';
  }

  return null;
}

async function crearSuperadministrador() {
  try {
    console.log('=== Registro manual del primer Superadministrador ===\n');

    // 1. Buscar el rol Superadministrador en la tabla roles
    const [roles] = await pool.query(
      'SELECT id_rol, nombre FROM roles WHERE nombre = ? LIMIT 1',
      [NOMBRE_ROL_SUPERADMIN]
    );

    if (roles.length === 0) {
      console.error(`No se encontró el rol "${NOMBRE_ROL_SUPERADMIN}" en la tabla roles.`);
      process.exitCode = 1;
      return;
    }

    const idRolSuperadmin = roles[0].id_rol;

    // 2. Verificar que no exista previamente un superadministrador
    const [superadminsExistentes] = await pool.query(
      'SELECT id_usuario FROM usuarios WHERE id_rol = ? LIMIT 1',
      [idRolSuperadmin]
    );

    if (superadminsExistentes.length > 0) {
      console.error('Ya existe un Superadministrador registrado en el sistema.');
      process.exitCode = 1;
      return;
    }

    // 3. Solicitar datos desde la terminal (contraseña oculta)
    const nombres = await preguntarTexto('Nombres: ');
    const apellidos = await preguntarTexto('Apellidos: ');
    const correo = (await preguntarTexto('Correo electrónico: ')).toLowerCase();
    const telefono = await preguntarTexto('Teléfono: ');

    // Se cierra readline antes de pasar stdin a modo raw para leer la contraseña oculta
    cerrarReadline();

    const password = await preguntarPassword('Ingrese su contraseña: ');
    const confirmarPassword = await preguntarPassword('Confirme su contraseña: ');

    const errorValidacion = validarDatos({
      nombres,
      apellidos,
      correo,
      telefono,
      password,
      confirmarPassword,
    });

    if (errorValidacion) {
      console.error(`Error de validación: ${errorValidacion}`);
      process.exitCode = 1;
      return;
    }

    // 4. Validar que no exista una cuenta con el mismo correo
    const [correosExistentes] = await pool.query(
      'SELECT id_usuario FROM usuarios WHERE correo = ? LIMIT 1',
      [correo]
    );

    if (correosExistentes.length > 0) {
      console.error('Ya existe una cuenta registrada con ese correo electrónico.');
      process.exitCode = 1;
      return;
    }

    // 5. Generar el hash de la contraseña con bcrypt
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    // 6. Insertar el superadministrador sin vincularlo a ninguna barbería
    const [resultado] = await pool.query(
      `INSERT INTO usuarios (
        id_rol,
        nombres,
        apellidos,
        correo,
        password_hash,
        telefono,
        estado,
        correo_verificado,
        fecha_creacion,
        fecha_actualizacion
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, NOW(), NOW())`,
      [idRolSuperadmin, nombres, apellidos, correo, passwordHash, telefono]
    );

    console.log('\nSuperadministrador registrado correctamente.');
    console.log(`ID de usuario: ${resultado.insertId}`);
    console.log(`Rol: ${NOMBRE_ROL_SUPERADMIN}`);
    console.log(`Correo: ${correo}`);
  } catch (error) {
    if (error.cancelado) {
      process.stdout.write(`\n${error.message}\n`);
      process.exitCode = 130;
    } else if (error.code === 'ER_DUP_ENTRY') {
      console.error('No se pudo registrar: el correo electrónico ya está en uso.');
      process.exitCode = 1;
    } else {
      console.error('Error al registrar el Superadministrador:', error.message);
      process.exitCode = 1;
    }
  } finally {
    if (!cerrandoPorCancelacion) {
      cerrarReadline();
      await pool.end();
    }
  }
}

crearSuperadministrador();
