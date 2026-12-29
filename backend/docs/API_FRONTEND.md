# GestorBarber — Contrato API Backend para Frontend

**Total de endpoints verificados en Express:** `83`  
**Base URL local:** `http://localhost:3000`  
**Autenticación:** `Authorization: Bearer <JWT>`  
**Zona horaria de negocio:** `America/Bogota`  
**Formato de respuestas:** `{ ok: true, ... }` en éxito; `{ ok: false, mensaje }` en error.  
**Roles DER V5:** `Superadministrador` (`1`), `Administrador` (`2`), `Empleado` (`3`, equivale a Barbero), `Cliente` (`4`).

---

## Sistema

| Método | Ruta | Rol | Descripción / Respuesta |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Público | `{ ok, mensaje, servidor, baseDatos }` |

---

## M1 — Autenticación y Perfil (`/api/auth`)

| Método | Ruta | Rol | Body / Params | Respuesta principal |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/login` | Público | `{ correo, password }` | `{ ok, token, usuario }` |
| `POST` | `/api/auth/registro-cliente` | Público | `{ nombres, apellidos, tipo_documento, numero_documento, telefono, correo, password }` | `{ ok, usuario, cliente }` |
| `POST` | `/api/auth/activar-cuenta` | Público | `{ token, password? }` | `{ ok, mensaje, usuario }` |
| `POST` | `/api/auth/recuperar-password` | Público | `{ correo }` | `{ ok, mensaje }` |
| `POST` | `/api/auth/restablecer-password` | Público | `{ token, password }` | `{ ok, mensaje }` |
| `GET` | `/api/auth/perfil` | Autenticado | — | `{ ok, usuario }` |
| `PUT` | `/api/auth/perfil` | Autenticado | `{ nombres, apellidos, telefono }` | `{ ok, usuario }` |

---

## M2 — Barberías y Suscripciones (`/api/barberias`)

| Método | Ruta | Rol | Body / Params | Respuesta principal |
| --- | --- | --- | --- | --- |
| `PATCH` | `/api/barberias/:id/codigo` | `Superadministrador`, `Administrador` | `:id` | `{ ok, barberia }` |
| `POST` | `/api/barberias` | `Superadministrador` | `{ nombre, direccion, telefono, correo? }` | `{ ok, barberia }` |
| `GET` | `/api/barberias` | `Superadministrador` | — | `{ ok, barberias }` |
| `GET` | `/api/barberias/:id` | `Superadministrador` | `:id` | `{ ok, barberia }` |
| `PUT` | `/api/barberias/:id` | `Superadministrador` | `{ nombre, direccion, telefono, correo? }` | `{ ok, barberia }` |
| `PATCH` | `/api/barberias/:id/estado` | `Superadministrador` | `{ estado: 0\|1 }` | `{ ok, barberia }` |
| `POST` | `/api/barberias/:id/administrador` | `Superadministrador` | `{ nombres, apellidos, correo, telefono }` | `{ ok, barberia, usuario, vinculo }` |
| `POST` | `/api/barberias/:id/administrador/reemplazo` | `Superadministrador` | `{ nombres, apellidos, correo, telefono }` | `{ ok, ... }` |
| `POST` | `/api/barberias/:id/administrador/reemplazo/confirmar` | `Superadministrador` | `{ id_usuario_nuevo, motivo? }` | `{ ok, ... }` |
| `POST` | `/api/barberias/:id/suscripciones` | `Superadministrador` | `{ referencia_pago, meses?: 1..12, valor?, fecha_pago? }` (fijo \$50.000/mes) | `{ ok, suscripcion, barberia, renovacion }` |
| `GET` | `/api/barberias/:id/suscripciones` | `Superadministrador` | `:id` | `{ ok, barberia, suscripcion_vigente, fecha_vencimiento_actual, valor_mensual_cop, historial }` |

---

## M3 — Clientes e Hijos (`/api/clientes` y `/api/admin/clientes`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `GET` | `/api/clientes/barberia/consultar` | `Cliente` | `?codigo=` | `{ ok, barberia }` |
| `POST` | `/api/clientes/barberia/vincular` | `Cliente` | `{ codigo_vinculacion }` | `{ ok, vinculacion }` |
| `POST` | `/api/clientes/barberia/desvincular` | `Cliente` | `{ motivo? }` | `{ ok, ... }` |
| `POST` | `/api/clientes/hijos` | `Cliente` | `{ nombres, apellidos, fecha_nacimiento }` | `{ ok, hijo }` |
| `GET` | `/api/clientes/hijos` | `Cliente` | — | `{ ok, hijos }` |
| `GET` | `/api/clientes/hijos/:id` | `Cliente` | `:id` | `{ ok, hijo }` |
| `PUT` | `/api/clientes/hijos/:id` | `Cliente` | `{ nombres, apellidos, fecha_nacimiento }` | `{ ok, hijo }` |
| `PATCH` | `/api/clientes/hijos/:id/estado` | `Cliente` | `{ estado: 0\|1 }` | `{ ok, hijo }` |
| `GET` | `/api/clientes/historial` | `Cliente` | `?fecha_desde=&fecha_hasta=&estado=` | `{ ok, historial }` |
| `GET` | `/api/admin/clientes` | `Administrador` | `?buscar=&estado=` | `{ ok, barberia, clientes }` |
| `GET` | `/api/admin/clientes/:id` | `Administrador` | `:id` | `{ ok, cliente, ... }` |
| `GET` | `/api/admin/clientes/:id/historial` | `Administrador` | `?fecha_desde=&fecha_hasta=&estado=` | `{ ok, barberia, cliente, historial }` |
| `POST` | `/api/admin/clientes` | `Administrador` | `{ nombres, apellidos, tipo_documento, numero_documento, telefono, correo }` | `{ ok, usuario, cliente, vinculacion }` |
| `PATCH` | `/api/admin/clientes/:id/estado` | `Administrador` | `{ estado, motivo? }` | `{ ok, ... }` |

---

## M3/M4 — Empleados, Horarios y Bloqueos (`/api/empleados`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `GET` | `/api/empleados/mi-horario` | `Empleado` | — | `{ ok, barberia, empleado, horarios, dias_descanso, resumen_semanal }` |
| `GET` | `/api/empleados/mis-bloqueos` | `Empleado` | `?estado=&fecha=&fecha_desde=&fecha_hasta=` | `{ ok, empleado, bloqueos }` |
| `POST` | `/api/empleados` | `Administrador` | `{ nombres, apellidos, correo, telefono }` | `{ ok, empleado }` |
| `GET` | `/api/empleados` | `Administrador` | `?buscar=&estado=` | `{ ok, barberia, empleados }` |
| `GET` | `/api/empleados/:id` | `Administrador` | `:id` | `{ ok, empleado }` |
| `PUT` | `/api/empleados/:id` | `Administrador` | `{ nombres, apellidos, correo, telefono }` | `{ ok, empleado }` |
| `PATCH` | `/api/empleados/:id/estado` | `Administrador` | `{ estado: 0\|1, id_empleado_reasignacion?, motivo? }` | `{ ok, empleado, citas_reasignadas, id_empleado_reasignacion }` |
| `POST` | `/api/empleados/:id/horarios` | `Administrador` | `{ dia_semana: 1..7, hora_inicio, hora_fin, estado?: 0\|1 }` | `{ ok, horario }` |
| `GET` | `/api/empleados/:id/horarios` | `Administrador` | `:id` | `{ ok, empleado, horarios, dias_descanso, resumen_semanal }` |
| `PUT` | `/api/empleados/:id/horarios/:idHorario` | `Administrador` | `{ dia_semana, hora_inicio, hora_fin, estado? }` | `{ ok, horario }` |
| `PATCH` | `/api/empleados/:id/horarios/:idHorario/estado` | `Administrador` | `{ estado: 0\|1 }` | `{ ok, horario }` |
| `DELETE` | `/api/empleados/:id/horarios/:idHorario` | `Administrador` | — | `{ ok, horario }` |
| `POST` | `/api/empleados/:id/bloqueos` | `Administrador` | `{ fecha, hora_inicio, hora_fin, motivo }` | `{ ok, bloqueo }` |
| `GET` | `/api/empleados/:id/bloqueos` | `Administrador` | `?estado=&fecha=&fecha_desde=&fecha_hasta=` | `{ ok, empleado, bloqueos }` |
| `PATCH` | `/api/empleados/:id/bloqueos/:idBloqueo/desactivar` | `Administrador` | — | `{ ok, bloqueo }` |

---

## M5 — Servicios (`/api/servicios`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `GET` | `/api/servicios` | `Administrador`, `Empleado`, `Cliente` | `?buscar=&estado=` (cliente solo activos) | `{ ok, barberia, servicios }` |
| `GET` | `/api/servicios/:id` | `Administrador`, `Empleado`, `Cliente` | `:id` | `{ ok, servicio }` |
| `POST` | `/api/servicios` | `Administrador` | `{ nombre, descripcion?, precio, duracion, estado? }` | `{ ok, servicio }` |
| `PUT` | `/api/servicios/:id` | `Administrador` | `{ nombre, descripcion?, precio, duracion, estado? }` | `{ ok, servicio }` |
| `PATCH` | `/api/servicios/:id/estado` | `Administrador` | `{ estado: 0\|1 }` | `{ ok, servicio }` |

---

## M4 — Citas (`/api/citas`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `GET` | `/api/citas/disponibilidad` | `Cliente`, `Administrador`, `Empleado` | `?fecha=YYYY-MM-DD&id_servicio=N&id_empleado?` | `{ ok, zona_horaria, barberia, fecha, dia_semana, nombre_dia, intervalo_minutos, servicio, horarios_disponibles }` |
| `GET` | `/api/citas` | `Administrador`, `Empleado`, `Cliente` | `?fecha=&estado=&id_empleado?` (solo Admin) | `{ ok, citas }` (orden `ASC`) |
| `GET` | `/api/citas/:id` | `Administrador`, `Empleado`, `Cliente` | `:id` | `{ ok, cita }` |
| `POST` | `/api/citas` | `Cliente`, `Administrador`, `Empleado` | `{ fecha, hora_inicio, id_servicio, id_hijo?, id_cliente?, id_empleado? }` | `{ ok, cita }` (inicia en `pendiente`) |
| `PATCH` | `/api/citas/:id/confirmar` | `Administrador`, `Empleado` | `{ motivo? }` | `{ ok, cita }` |
| `PATCH` | `/api/citas/:id/rechazar` | `Administrador`, `Empleado` | `{ motivo? }` | `{ ok, cita }` |
| `PATCH` | `/api/citas/:id/reagendar` | `Cliente`, `Administrador`, `Empleado` | `{ fecha, hora_inicio, id_empleado?, motivo? }` | `{ ok, cita }` |
| `PATCH` | `/api/citas/:id/cancelar` | `Cliente`, `Administrador`, `Empleado` | `{ motivo? }` | `{ ok, cita }` |
| `PATCH` | `/api/citas/:id/completar` | `Administrador`, `Empleado` | `{ motivo? }` | `{ ok, cita }` |
| `PATCH` | `/api/citas/:id/no-asistio` | `Administrador`, `Empleado` | `{ motivo? }` | `{ ok, cita }` |

---

## M6 — Inventario y Movimientos (`/api/productos`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `POST` | `/api/productos/movimientos` | `Administrador` | `{ id_producto, tipo_movimiento: entrada\|salida\|consumo\|ajuste, cantidad?, stock_resultante?, direccion?, motivo }` | `{ ok, movimiento }` |
| `GET` | `/api/productos/movimientos` | `Administrador` | `?id_producto=&tipo_movimiento=&fecha=&fecha_desde=&fecha_hasta=` | `{ ok, barberia, movimientos }` |
| `GET` | `/api/productos/:id/movimientos` | `Administrador` | `?tipo_movimiento=&fecha=&fecha_desde=&fecha_hasta=` | `{ ok, barberia, movimientos }` |
| `GET` | `/api/productos` | `Administrador`, `Empleado` | `?buscar=&tipo_producto=&estado=&stock_bajo=0\|1` | `{ ok, barberia, alertas_stock_bajo, productos }` |
| `GET` | `/api/productos/:id` | `Administrador`, `Empleado` | `:id` | `{ ok, producto }` |
| `POST` | `/api/productos` | `Administrador` | `{ nombre, descripcion?, imagen_url?, tipo_producto: interno\|venta\|mixto, unidad_medida, precio_compra, precio_venta?, stock_actual, stock_minimo, estado? }` | `{ ok, producto }` |
| `PUT` | `/api/productos/:id` | `Administrador` | Igual sin `stock_actual` | `{ ok, producto }` |
| `PATCH` | `/api/productos/:id/estado` | `Administrador` | `{ estado: 0\|1 }` | `{ ok, producto }` |

---

## M7 — Ventas y Comprobantes (`/api/ventas`)

| Método | Ruta | Rol | Body / Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `POST` | `/api/ventas` | `Administrador`, `Empleado` | `{ tipo_venta: directa\|cita, metodo_pago: efectivo\|transferencia\|tarjeta, id_cliente?, id_cita?, detalles: [{ tipo_detalle, id_servicio?, id_producto?, id_empleado?, cantidad }] }` | `{ ok, venta }` |
| `GET` | `/api/ventas` | `Administrador`, `Empleado` | `?fecha=&id_empleado? (Admin)&metodo_pago=&estado=` | `{ ok, resumen: { total_ventas, total_registradas, total_anuladas, ingresos_efectivos }, ventas }` |
| `GET` | `/api/ventas/:id/comprobante` | `Administrador`, `Empleado` | `:id` | `{ ok, comprobante }` |
| `GET` | `/api/ventas/:id` | `Administrador`, `Empleado` | `:id` | `{ ok, venta }` |
| `PATCH` | `/api/ventas/:id/anular` | `Administrador` | `{ motivo }` | `{ ok, venta }` |

---

## M8 — Reportes y Dashboards (`/api/reportes`)

| Método | Ruta | Rol | Query | Respuesta principal |
| --- | --- | --- | --- | --- |
| `GET` | `/api/reportes/superadmin/dashboard` | `Superadministrador` | `?fecha_desde=&fecha_hasta=` | `{ ok, barberias, suscripciones, usuarios_por_rol, ingresos_suscripciones, graficas, historial_pagos }` |
| `GET` | `/api/reportes/superadmin/pagos` | `Superadministrador` | `?fecha_desde=&fecha_hasta=&id_barberia=&estado=` | `{ ok, resumen, pagos }` |
| `GET` | `/api/reportes/dashboard` | `Administrador` | `?fecha_desde=&fecha_hasta=` | `{ ok, resumen, citas_por_estado, servicios_mas_solicitados, productos_mas_vendidos, productos_stock_bajo, graficas }` |
| `GET` | `/api/reportes/inventario` | `Administrador` | `?fecha_desde=&fecha_hasta=&tipo_producto=&stock_bajo=1&id_producto=` | `{ ok, existencias_actuales, productos_stock_bajo, resumen_movimientos }` |
| `GET` | `/api/reportes/ventas` | `Administrador`, `Empleado` | `?fecha_desde=&fecha_hasta=&id_empleado? (Admin)&metodo_pago=` | `{ ok, resumen, ventas_por_metodo_pago, ventas_por_empleado, servicios_mas_vendidos, productos_mas_vendidos, ingresos_por_dia, ingresos_por_mes }` |
| `GET` | `/api/reportes/citas` | `Administrador`, `Empleado` | `?fecha_desde=&fecha_hasta=&id_empleado? (Admin)&id_servicio=&estado=` | `{ ok, resumen, citas_por_estado, citas_por_empleado, citas_por_servicio }` |
| `GET` | `/api/reportes/empleados` | `Administrador`, `Empleado` | `?fecha_desde=&fecha_hasta=&id_empleado? (Admin)` | `{ ok, empleados }` |
