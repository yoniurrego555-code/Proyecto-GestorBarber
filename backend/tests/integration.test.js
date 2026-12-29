const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');

const backendDir = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(backendDir, '.env') });

// Desactiva envíos reales de correo durante la suite de integración
process.env.EMAIL_ENABLED = 'false';

const mysql = require('mysql2/promise');
const express = require('express');
const jwt = require('jsonwebtoken');

// Inyectar pool real con múltiples conexiones independientes (necesario para probar concurrencia InnoDB real)
const poolModulePath = require.resolve(path.join(backendDir, 'src/config/db.js'));
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  allowPublicKeyRetrieval: true,
});

require.cache[poolModulePath] = {
  id: poolModulePath,
  filename: poolModulePath,
  loaded: true,
  exports: pool,
};

const { hashearToken } = require(path.join(backendDir, 'src/utils/token.js'));

const authRoutes = require(path.join(backendDir, 'src/routes/auth.routes.js'));
const barberiasRoutes = require(path.join(backendDir, 'src/routes/barberias.routes.js'));
const clientesRoutes = require(path.join(backendDir, 'src/routes/clientes.routes.js'));
const adminClientesRoutes = require(path.join(backendDir, 'src/routes/adminClientes.routes.js'));
const empleadosRoutes = require(path.join(backendDir, 'src/routes/empleados.routes.js'));
const serviciosRoutes = require(path.join(backendDir, 'src/routes/servicios.routes.js'));
const citasRoutes = require(path.join(backendDir, 'src/routes/citas.routes.js'));
const productosRoutes = require(path.join(backendDir, 'src/routes/productos.routes.js'));
const ventasRoutes = require(path.join(backendDir, 'src/routes/ventas.routes.js'));
const reportesRoutes = require(path.join(backendDir, 'src/routes/reportes.routes.js'));

const sufijo = crypto.randomBytes(3).toString('hex').toLowerCase();
const correoDe = (alias) => `int_${alias}_${sufijo}@gestorbarber.test`;
const docDe = (num) => `99${sufijo.slice(0, 4)}${num}`.slice(0, 20);

const ids = {
  barberias: [],
  usuarios: [],
};

let server;
let baseUrl;

const ctx = {};

function firmar(idUsuario) {
  return jwt.sign({ id_usuario: idUsuario }, process.env.JWT_SECRET, {
    expiresIn: '2h',
  });
}

async function reqJson(method, urlPath, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function crearTokenActivacionDirecto(idUsuario) {
  const tokenPlano = crypto.randomBytes(24).toString('hex');
  await pool.query(
    `INSERT INTO recuperaciones_password (
      id_usuario, token_hash, tipo, fecha_creacion, fecha_expiracion, fecha_uso
    ) VALUES (?, ?, 'activacion', NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR), NULL)`,
    [idUsuario, hashearToken(tokenPlano)]
  );
  return tokenPlano;
}

describe('GestorBarber — Pruebas finales de integración (M1–M8)', () => {
  before(async () => {
    const app = express();
    app.use(express.json());
    app.get('/api/health', async (req, res) => {
      await pool.query('SELECT 1');
      res.status(200).json({ ok: true });
    });
    app.use('/api/auth', authRoutes);
    app.use('/api/barberias', barberiasRoutes);
    app.use('/api/clientes', clientesRoutes);
    app.use('/api/admin/clientes', adminClientesRoutes);
    app.use('/api/empleados', empleadosRoutes);
    app.use('/api/servicios', serviciosRoutes);
    app.use('/api/citas', citasRoutes);
    app.use('/api/productos', productosRoutes);
    app.use('/api/ventas', ventasRoutes);
    app.use('/api/reportes', reportesRoutes);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Superadministrador temporal aislado para ejecutar el flujo completo
    const [uSup] = await pool.query(
      `INSERT INTO usuarios (
        id_rol, nombres, apellidos, correo, password_hash, telefono, estado, correo_verificado, fecha_creacion, fecha_actualizacion
      ) VALUES (1, 'Super', 'Integracion', ?, 'hash_test', '3000000000', 1, 1, NOW(), NOW())`,
      [correoDe('super')]
    );
    ctx.idSuper = uSup.insertId;
    ids.usuarios.push(ctx.idSuper);
    ctx.tokSuper = firmar(ctx.idSuper);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    // Limpieza estricta en orden inverso de llaves foráneas solo sobre los IDs creados en esta suite
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      if (ids.barberias.length > 0) {
        const bIds = ids.barberias;
        await conn.query(
          `DELETE m FROM movimientos_inventario m
           INNER JOIN productos p ON m.id_producto = p.id_producto
           WHERE p.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query(
          `DELETE dv FROM detalle_venta dv
           INNER JOIN ventas v ON dv.id_venta = v.id_venta
           WHERE v.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query('DELETE FROM ventas WHERE id_barberia IN (?)', [bIds]);
        await conn.query(
          `DELETE dc FROM detalle_cita dc
           INNER JOIN citas c ON dc.id_cita = c.id_cita
           INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
           WHERE cb.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query(
          `DELETE c FROM citas c
           INNER JOIN cliente_barberia cb ON c.id_cliente_barberia = cb.id_cliente_barberia
           WHERE cb.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query(
          `DELETE bl FROM bloqueos_horarios bl
           INNER JOIN empleados e ON bl.id_empleado = e.id_empleado
           INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
           WHERE ub.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query(
          `DELETE h FROM horarios_empleados h
           INNER JOIN empleados e ON h.id_empleado = e.id_empleado
           INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
           WHERE ub.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query('DELETE FROM productos WHERE id_barberia IN (?)', [bIds]);
        await conn.query('DELETE FROM servicios WHERE id_barberia IN (?)', [bIds]);
        await conn.query('DELETE FROM cliente_barberia WHERE id_barberia IN (?)', [bIds]);
        await conn.query(
          `DELETE e FROM empleados e
           INNER JOIN usuario_barberia ub ON e.id_usuario_barberia = ub.id_usuario_barberia
           WHERE ub.id_barberia IN (?)`,
          [bIds]
        );
        await conn.query('DELETE FROM usuario_barberia WHERE id_barberia IN (?)', [bIds]);
        await conn.query('DELETE FROM suscripciones WHERE id_barberia IN (?)', [bIds]);
        await conn.query('DELETE FROM barberias WHERE id_barberia IN (?)', [bIds]);
      }

      if (ids.usuarios.length > 0) {
        const uIds = ids.usuarios;
        await conn.query(
          `DELETE h FROM hijos h
           INNER JOIN clientes c ON h.id_cliente = c.id_cliente
           WHERE c.id_usuario IN (?)`,
          [uIds]
        );
        await conn.query('DELETE FROM clientes WHERE id_usuario IN (?)', [uIds]);
        await conn.query(
          'DELETE FROM recuperaciones_password WHERE id_usuario IN (?)',
          [uIds]
        );
        await conn.query('DELETE FROM usuarios WHERE id_usuario IN (?)', [uIds]);
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      console.error('Error al limpiar datos de prueba:', err);
    } finally {
      conn.release();
      await pool.end();
    }
  });

  it('Flujo 1: Registro de barbería, administrador principal, activación, suscripción y renovación', async () => {
    const rB1 = await reqJson('POST', '/api/barberias', ctx.tokSuper, {
      nombre: `Barberia Int A ${sufijo}`,
      direccion: 'Calle 10 # 20-30',
      telefono: '3101112233',
      correo: correoDe('barA'),
    });
    assert.equal(rB1.status, 201);
    ctx.idBarA = rB1.data.barberia.id_barberia;
    ctx.codBarA = rB1.data.barberia.codigo_vinculacion;
    ids.barberias.push(ctx.idBarA);

    const rB2 = await reqJson('POST', '/api/barberias', ctx.tokSuper, {
      nombre: `Barberia Int B ${sufijo}`,
      direccion: 'Carrera 5 # 1-2',
      telefono: '3102223344',
      correo: correoDe('barB'),
    });
    assert.equal(rB2.status, 201);
    ctx.idBarB = rB2.data.barberia.id_barberia;
    ids.barberias.push(ctx.idBarB);

    // Registrar admin principal de Barbería A
    const rAdmA = await reqJson(
      'POST',
      `/api/barberias/${ctx.idBarA}/administrador`,
      ctx.tokSuper,
      {
        nombres: 'Admin',
        apellidos: 'Uno',
        correo: correoDe('adminA'),
        telefono: '3001110001',
      }
    );
    assert.equal(rAdmA.status, 201);
    ctx.idAdminA = rAdmA.data.usuario.id_usuario;
    ids.usuarios.push(ctx.idAdminA);

    const tokActAdm = await crearTokenActivacionDirecto(ctx.idAdminA);
    const rActAdm = await reqJson('POST', '/api/auth/activar-cuenta', null, {
      token: tokActAdm,
      password: 'Password123!',
    });
    assert.equal(rActAdm.status, 200);

    const rLoginAdm = await reqJson('POST', '/api/auth/login', null, {
      correo: correoDe('adminA'),
      password: 'Password123!',
    });
    assert.equal(rLoginAdm.status, 200);
    ctx.tokAdminA = rLoginAdm.data.token;

    // Registrar admin principal de Barbería B (para aislamiento y suscripción vencida)
    const rAdmB = await reqJson(
      'POST',
      `/api/barberias/${ctx.idBarB}/administrador`,
      ctx.tokSuper,
      {
        nombres: 'Admin',
        apellidos: 'Dos',
        correo: correoDe('adminB'),
        telefono: '3002220002',
      }
    );
    assert.equal(rAdmB.status, 201);
    ctx.idAdminB = rAdmB.data.usuario.id_usuario;
    ids.usuarios.push(ctx.idAdminB);
    const tokActAdmB = await crearTokenActivacionDirecto(ctx.idAdminB);
    await reqJson('POST', '/api/auth/activar-cuenta', null, {
      token: tokActAdmB,
      password: 'Password123!',
    });
    const rLoginAdmB = await reqJson('POST', '/api/auth/login', null, {
      correo: correoDe('adminB'),
      password: 'Password123!',
    });
    ctx.tokAdminB = rLoginAdmB.data.token;

    // Suscripción inicial + renovación en Barbería A (encadenamiento de vigencia; valor fijo $50.000/mes)
    const rSub1 = await reqJson(
      'POST',
      `/api/barberias/${ctx.idBarA}/suscripciones`,
      ctx.tokSuper,
      {
        meses: 1,
        referencia_pago: `REF-A1-${sufijo}`,
      }
    );
    assert.equal(rSub1.status, 201);

    const rSub2 = await reqJson(
      'POST',
      `/api/barberias/${ctx.idBarA}/suscripciones`,
      ctx.tokSuper,
      {
        meses: 2,
        referencia_pago: `REF-A2-${sufijo}`,
      }
    );
    assert.equal(rSub2.status, 201);

    const rListSubs = await reqJson(
      'GET',
      `/api/barberias/${ctx.idBarA}/suscripciones`,
      ctx.tokSuper
    );
    assert.equal(rListSubs.status, 200);
    assert.equal(rListSubs.data.historial.length, 2);

    // Suscripción de Barbería B vencida para probar restricciones del Flujo 8
    await pool.query(
      `INSERT INTO suscripciones (
        id_barberia, registrado_por, fecha_inicio, fecha_vencimiento, valor, fecha_pago, referencia_pago, estado
      ) VALUES (?, ?, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 1 DAY), 40000, NOW(), ?, 'activa')`,
      [ctx.idBarB, ctx.idSuper, `REF-BEXP-${sufijo}`]
    );
  });

  it('Flujo 2: Registro autónomo, activación y vinculación del cliente + hijo', async () => {
    const rReg = await reqJson('POST', '/api/auth/registro-cliente', null, {
      nombres: 'Ana',
      apellidos: 'Cliente',
      tipo_documento: 'CC',
      numero_documento: docDe('01'),
      telefono: '3201112233',
      correo: correoDe('cli1'),
      password: 'Password123!',
    });
    assert.equal(rReg.status, 201);
    ctx.idCli1U = rReg.data.usuario.id_usuario;
    ctx.idCli1 = rReg.data.cliente.id_cliente;
    ids.usuarios.push(ctx.idCli1U);

    const tokAct = await crearTokenActivacionDirecto(ctx.idCli1U);
    assert.equal(
      (await reqJson('POST', '/api/auth/activar-cuenta', null, { token: tokAct }))
        .status,
      200
    );

    const rLogin = await reqJson('POST', '/api/auth/login', null, {
      correo: correoDe('cli1'),
      password: 'Password123!',
    });
    assert.equal(rLogin.status, 200);
    ctx.tokCli1 = rLogin.data.token;

    const rCons = await reqJson(
      'GET',
      `/api/clientes/barberia/consultar?codigo=${ctx.codBarA}`,
      ctx.tokCli1
    );
    assert.equal(rCons.status, 200);

    const rVinc = await reqJson(
      'POST',
      '/api/clientes/barberia/vincular',
      ctx.tokCli1,
      { codigo_vinculacion: ctx.codBarA }
    );
    assert.equal(rVinc.status, 201);

    const rHijo = await reqJson('POST', '/api/clientes/hijos', ctx.tokCli1, {
      nombres: 'Mateo',
      apellidos: 'Hijo',
      fecha_nacimiento: '2019-05-10',
    });
    assert.equal(rHijo.status, 201);
    ctx.idHijo = rHijo.data.hijo.id_hijo;
  });

  it('Flujo 3: Registro de empleados, horarios, bloqueos y servicios', async () => {
    const rEmp = await reqJson('POST', '/api/empleados', ctx.tokAdminA, {
      nombres: 'Carlos',
      apellidos: 'Barbero',
      correo: correoDe('emp1'),
      telefono: '3112223344',
    });
    assert.equal(rEmp.status, 201);
    ctx.idEmp1 = rEmp.data.empleado.id_empleado;
    ctx.idEmp1U = rEmp.data.empleado.usuario.id_usuario;
    ids.usuarios.push(ctx.idEmp1U);

    const tokActEmp = await crearTokenActivacionDirecto(ctx.idEmp1U);
    assert.equal(
      (
        await reqJson('POST', '/api/auth/activar-cuenta', null, {
          token: tokActEmp,
          password: 'Password123!',
        })
      ).status,
      200
    );
    ctx.tokEmp1 = (
      await reqJson('POST', '/api/auth/login', null, {
        correo: correoDe('emp1'),
        password: 'Password123!',
      })
    ).data.token;

    // Horario Lunes (1) 08:00-14:00
    const rHor = await reqJson(
      'POST',
      `/api/empleados/${ctx.idEmp1}/horarios`,
      ctx.tokAdminA,
      { dia_semana: 1, hora_inicio: '08:00', hora_fin: '14:00' }
    );
    assert.equal(rHor.status, 201);

    // Bloqueo temporal Lunes 2027-01-04 12:00-13:00
    const rBlq = await reqJson(
      'POST',
      `/api/empleados/${ctx.idEmp1}/bloqueos`,
      ctx.tokAdminA,
      {
        fecha: '2027-01-04',
        hora_inicio: '12:00',
        hora_fin: '13:00',
        motivo: 'Almuerzo',
      }
    );
    assert.equal(rBlq.status, 201);

    // Barbero consulta sus propios bloqueos
    const rMisBlq = await reqJson(
      'GET',
      '/api/empleados/mis-bloqueos',
      ctx.tokEmp1
    );
    assert.equal(rMisBlq.status, 200);
    assert.equal(rMisBlq.data.bloqueos.length, 1);

    // Servicio Corte Clásico (25000, 30 min)
    const rSrv = await reqJson('POST', '/api/servicios', ctx.tokAdminA, {
      nombre: `Corte Clásico ${sufijo}`,
      precio: 25000,
      duracion: 30,
    });
    assert.equal(rSrv.status, 201);
    ctx.idServicio = rSrv.data.servicio.id_servicio;
  });

  it('Flujo 4: Disponibilidad, agendamiento, confirmación, reagendamiento, cancelación y finalización', async () => {
    const fecha = '2027-01-04'; // lunes futuro

    // Admin y Cliente consultan disponibilidad; 12:00-13:00 está bloqueado
    const rDisp = await reqJson(
      'GET',
      `/api/citas/disponibilidad?fecha=${fecha}&id_servicio=${ctx.idServicio}`,
      ctx.tokCli1
    );
    assert.equal(rDisp.status, 200);
    assert.equal(
      rDisp.data.horarios_disponibles.some((s) => s.hora_inicio === '12:00'),
      false
    );

    // Cliente agenda cita para sí mismo -> pendiente
    const rCita1 = await reqJson('POST', '/api/citas', ctx.tokCli1, {
      fecha,
      hora_inicio: '09:00',
      id_servicio: ctx.idServicio,
    });
    assert.equal(rCita1.status, 201);
    assert.equal(rCita1.data.cita.estado, 'pendiente');
    ctx.idCita1 = rCita1.data.cita.id_cita;

    // Barbero confirma -> confirmada
    const rConf = await reqJson(
      'PATCH',
      `/api/citas/${ctx.idCita1}/confirmar`,
      ctx.tokEmp1
    );
    assert.equal(rConf.status, 200);
    assert.equal(rConf.data.cita.estado, 'confirmada');

    // Admin reagenda conservando 'confirmada'
    const rRea = await reqJson(
      'PATCH',
      `/api/citas/${ctx.idCita1}/reagendar`,
      ctx.tokAdminA,
      { fecha, hora_inicio: '09:30' }
    );
    assert.equal(rRea.status, 200);
    assert.equal(rRea.data.cita.estado, 'confirmada');

    // Cliente agenda segunda cita para hijo y luego la cancela
    const rCitaHijo = await reqJson('POST', '/api/citas', ctx.tokCli1, {
      fecha,
      hora_inicio: '10:30',
      id_servicio: ctx.idServicio,
      id_hijo: ctx.idHijo,
    });
    assert.equal(rCitaHijo.status, 201);
    const rCanc = await reqJson(
      'PATCH',
      `/api/citas/${rCitaHijo.data.cita.id_cita}/cancelar`,
      ctx.tokCli1,
      { motivo: 'Reprogramación' }
    );
    assert.equal(rCanc.status, 200);
    assert.equal(rCanc.data.cita.estado, 'cancelada');

    // Retroceder fecha de cita1 en BD para poder completarla y probar venta desde cita
    await pool.query(
      "UPDATE citas SET fecha_hora_inicio = '2026-12-20 09:30:00', fecha_hora_fin = '2026-12-20 10:00:00' WHERE id_cita = ?",
      [ctx.idCita1]
    );
    const rComp = await reqJson(
      'PATCH',
      `/api/citas/${ctx.idCita1}/completar`,
      ctx.tokEmp1
    );
    assert.equal(rComp.status, 200);
    assert.equal(rComp.data.cita.estado, 'completada');
  });

  it('Flujo 5 y 6: Productos, movimientos, ventas (cita y directa), anulación y devolución de stock', async () => {
    const rProd = await reqJson('POST', '/api/productos', ctx.tokAdminA, {
      nombre: `Pomada Int ${sufijo}`,
      tipo_producto: 'mixto',
      unidad_medida: 'unidad',
      precio_compra: 12000,
      precio_venta: 30000,
      stock_actual: 2,
      stock_minimo: 2,
    });
    assert.equal(rProd.status, 201);
    assert.equal(rProd.data.producto.alerta_stock_bajo, true);
    ctx.idProducto = rProd.data.producto.id_producto;

    // Entrada: 2 -> 5
    const rEnt = await reqJson(
      'POST',
      '/api/productos/movimientos',
      ctx.tokAdminA,
      {
        id_producto: ctx.idProducto,
        tipo_movimiento: 'entrada',
        cantidad: 3,
        motivo: 'Reposición inicial',
      }
    );
    assert.equal(rEnt.status, 201);
    assert.equal(rEnt.data.movimiento.stock_resultante, 5);

    // Venta desde cita completada (+1 pomada 30000 -> total 55000, stock 5 -> 4)
    const rV1 = await reqJson('POST', '/api/ventas', ctx.tokEmp1, {
      tipo_venta: 'cita',
      id_cita: ctx.idCita1,
      metodo_pago: 'transferencia',
      detalles: [
        { tipo_detalle: 'producto', id_producto: ctx.idProducto, cantidad: 1 },
      ],
    });
    assert.equal(rV1.status, 201);
    assert.equal(rV1.data.venta.total, 55000);
    ctx.idVenta1 = rV1.data.venta.id_venta;

    // Venta directa a cliente ocasional (2 pomadas -> 60000, stock 4 -> 2)
    const rV2 = await reqJson('POST', '/api/ventas', ctx.tokAdminA, {
      tipo_venta: 'directa',
      metodo_pago: 'efectivo',
      detalles: [
        { tipo_detalle: 'producto', id_producto: ctx.idProducto, cantidad: 2 },
      ],
    });
    assert.equal(rV2.status, 201);
    assert.equal(rV2.data.venta.total, 60000);
    ctx.idVenta2 = rV2.data.venta.id_venta;

    // Anular venta 2 -> devuelve 2 unidades (stock 2 -> 4)
    const rAnu = await reqJson(
      'PATCH',
      `/api/ventas/${ctx.idVenta2}/anular`,
      ctx.tokAdminA,
      { motivo: 'Error en cobro' }
    );
    assert.equal(rAnu.status, 200);
    assert.equal(rAnu.data.venta.estado, 'anulada');

    const rPCheck = await reqJson(
      'GET',
      `/api/productos/${ctx.idProducto}`,
      ctx.tokAdminA
    );
    assert.equal(rPCheck.data.producto.stock_actual, 4);

    // Comprobante interno identifica anulación
    const rCmp = await reqJson(
      'GET',
      `/api/ventas/${ctx.idVenta2}/comprobante`,
      ctx.tokAdminA
    );
    assert.equal(rCmp.status, 200);
    assert.equal(rCmp.data.comprobante.anulada, true);
    assert.equal(rCmp.data.comprobante.total_pagado, 0);
  });

  it('Flujo 7: Consistencia de reportes (excluye venta anulada)', async () => {
    const rDash = await reqJson(
      'GET',
      '/api/reportes/dashboard',
      ctx.tokAdminA
    );
    assert.equal(rDash.status, 200);
    assert.equal(rDash.data.resumen.total_ingresos, 55000);
    assert.equal(rDash.data.resumen.cantidad_ventas, 1);
    assert.equal(rDash.data.resumen.ventas_anuladas, 1);
    assert.equal(rDash.data.citas_por_estado.completada, 1);
    assert.equal(rDash.data.citas_por_estado.cancelada, 1);

    const rSuper = await reqJson(
      'GET',
      `/api/reportes/superadmin/pagos?id_barberia=${ctx.idBarA}`,
      ctx.tokSuper
    );
    assert.equal(rSuper.status, 200);
    assert.equal(rSuper.data.resumen.total_ingresos, 150000);
  });

  it('Flujo 8: Restricciones por suscripción vencida (Barbería B)', async () => {
    const rSrvB = await reqJson('POST', '/api/servicios', ctx.tokAdminB, {
      nombre: 'Corte Bloqueado',
      precio: 20000,
      duracion: 30,
    });
    assert.equal(rSrvB.status, 403);

    // Lectura de reportes con suscripción vencida SÍ permitida
    const rRepB = await reqJson(
      'GET',
      '/api/reportes/dashboard',
      ctx.tokAdminB
    );
    assert.equal(rRepB.status, 200);
  });

  it('Flujo 9: Autenticación, permisos y aislamiento entre barberías', async () => {
    assert.equal(
      (await reqJson('GET', '/api/ventas')).status,
      401
    );
    assert.equal(
      (await reqJson('GET', '/api/reportes/dashboard', ctx.tokCli1)).status,
      403
    );
    assert.equal(
      (await reqJson('GET', '/api/reportes/superadmin/dashboard', ctx.tokAdminA)).status,
      403
    );
    assert.equal(
      (await reqJson('GET', `/api/ventas/${ctx.idVenta1}`, ctx.tokAdminB)).status,
      404
    );
  });

  it('Flujo 10: Concurrencia real en conexiones independientes (evitar citas duplicadas y stock negativo)', async () => {
    // 10a. Dos solicitudes simultáneas de venta por 3 unidades cuando solo quedan 4 -> exactamente una 201 y una 409; stock final = 1
    const [rv1, rv2] = await Promise.all([
      reqJson('POST', '/api/ventas', ctx.tokAdminA, {
        tipo_venta: 'directa',
        metodo_pago: 'efectivo',
        detalles: [
          { tipo_detalle: 'producto', id_producto: ctx.idProducto, cantidad: 3 },
        ],
      }),
      reqJson('POST', '/api/ventas', ctx.tokAdminA, {
        tipo_venta: 'directa',
        metodo_pago: 'tarjeta',
        detalles: [
          { tipo_detalle: 'producto', id_producto: ctx.idProducto, cantidad: 3 },
        ],
      }),
    ]);
    const codVentas = [rv1.status, rv2.status].sort((a, b) => a - b);
    assert.deepEqual(codVentas, [201, 409]);

    const rPFinal = await reqJson(
      'GET',
      `/api/productos/${ctx.idProducto}`,
      ctx.tokAdminA
    );
    assert.equal(rPFinal.data.producto.stock_actual, 1);

    // 10b. Dos solicitudes simultáneas de cita para el mismo titular/horario -> exactamente una 201 y una 409
    const [rc1, rc2] = await Promise.all([
      reqJson('POST', '/api/citas', ctx.tokCli1, {
        fecha: '2027-01-04',
        hora_inicio: '11:00',
        id_servicio: ctx.idServicio,
      }),
      reqJson('POST', '/api/citas', ctx.tokCli1, {
        fecha: '2027-01-04',
        hora_inicio: '11:00',
        id_servicio: ctx.idServicio,
      }),
    ]);
    const codCitas = [rc1.status, rc2.status].sort((a, b) => a - b);
    assert.deepEqual(codCitas, [201, 409]);
  });
});
