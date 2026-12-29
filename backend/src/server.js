const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');
const pool = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const barberiasRoutes = require('./routes/barberias.routes');
const clientesRoutes = require('./routes/clientes.routes');
const adminClientesRoutes = require('./routes/adminClientes.routes');
const empleadosRoutes = require('./routes/empleados.routes');
const serviciosRoutes = require('./routes/servicios.routes');
const citasRoutes = require('./routes/citas.routes');
const productosRoutes = require('./routes/productos.routes');
const ventasRoutes = require('./routes/ventas.routes');
const reportesRoutes = require('./routes/reportes.routes');

const app = express();
const puerto = Number(process.env.PORT) || 3000;

// Middlewares globales
app.use(cors());
app.use(express.json());

// Ruta de verificación del estado del servidor y la conexión a MySQL
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');

    return res.status(200).json({
      ok: true,
      mensaje: 'Servidor y base de datos operativos',
      servidor: 'activo',
      baseDatos: 'conectada',
    });
  } catch (error) {
    console.error('Error al verificar la conexión con MySQL:', error.message);

    return res.status(500).json({
      ok: false,
      mensaje: 'El servidor está activo, pero no se pudo conectar a la base de datos',
      servidor: 'activo',
      baseDatos: 'desconectada',
    });
  }
});

// Rutas de autenticación
app.use('/api/auth', authRoutes);

// Rutas de gestión de barberías (solo Superadministrador, excepto PATCH /:id/codigo)
app.use('/api/barberias', barberiasRoutes);

// Rutas de clientes (solo Cliente autenticado y activo)
app.use('/api/clientes', clientesRoutes);

// Rutas de gestión de clientes por el administrador de la barbería
app.use('/api/admin/clientes', adminClientesRoutes);

// Rutas de gestión de empleados (solo Administrador de la barbería)
app.use('/api/empleados', empleadosRoutes);

// Rutas del catálogo de servicios (M5)
app.use('/api/servicios', serviciosRoutes);

// Rutas de citas y disponibilidad (M4)
app.use('/api/citas', citasRoutes);

// Rutas de gestión de productos / inventario (M6)
app.use('/api/productos', productosRoutes);

// Rutas de ventas (M7)
app.use('/api/ventas', ventasRoutes);

// Rutas de reportes y dashboard administrativo (M8)
app.use('/api/reportes', reportesRoutes);

// Inicio del servidor HTTP
app.listen(puerto, () => {
  console.log(`Servidor GestorBarber ejecutándose en http://localhost:${puerto}`);
});
