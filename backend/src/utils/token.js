const crypto = require('crypto');

// Genera un token aleatorio criptográficamente seguro (64 caracteres hexadecimales)
function generarTokenSeguro() {
  return crypto.randomBytes(32).toString('hex');
}

// Calcula el hash SHA-256 del token para almacenarlo y buscarlo sin exponer el valor real
function hashearToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = {
  generarTokenSeguro,
  hashearToken,
};
 
