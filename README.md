
# GestorBarber

Plataforma web para la gestión administrativa y operativa de pequeñas y medianas barberías.

## Descripción del proyecto

GestorBarber es un sistema web orientado a pequeñas y medianas barberías, desarrollado inicialmente para el barrio Andalucía, comuna 2 Santa Cruz, Medellín, Antioquia.

El sistema permitirá centralizar la gestión de clientes, empleados, citas, servicios, inventario, ventas y reportes, facilitando la organización de los procesos administrativos y operativos de cada establecimiento.

Los clientes adultos podrán crear una cuenta, vincularse a una barbería mediante un código único y agendar citas para ellos o sus hijos menores de edad.

El proyecto se desarrolla individualmente bajo la modalidad de proyecto productivo del programa Técnico en Programación de Software del SENA.

## Objetivo general

Desarrollar e implementar un sistema web para la gestión integral de pequeñas y medianas barberías, facilitando la administración de clientes, empleados, citas, servicios, inventario, ventas y reportes.

## Módulos del sistema

### M1. Usuarios, roles y permisos

- Inicio de sesión y recuperación de contraseña.
- Gestión de usuarios.
- Permisos predefinidos según el rol.
- Registro y administración de barberías.
- Gestión de suscripciones.
- Generación de códigos de vinculación.

### M2. Gestión de clientes

- Registro y actualización de clientes.
- Vinculación a barberías mediante código.
- Registro de hijos menores de edad.
- Consulta del historial de citas.
- Desvinculación y vinculación a otra barbería.

### M3. Gestión de empleados

- Registro y actualización de empleados.
- Configuración de horarios laborales.
- Gestión de descansos y ausencias.
- Activación y desactivación de empleados.

### M4. Gestión de citas

- Consulta de horarios disponibles.
- Agendamiento de citas propias y para hijos menores.
- Selección de uno o varios servicios por cita.
- Cálculo automático del precio y duración.
- Confirmación y asignación de barbero.
- Reagendamiento y cancelación.
- Control de disponibilidad y estados de citas.

### M5. Gestión de servicios

- Registro y actualización de servicios.
- Administración de precios y duración.
- Activación y desactivación de servicios.

### M6. Gestión de inventario

- Registro y actualización de productos.
- Control de existencias.
- Registro de entradas y salidas.
- Alertas de stock mínimo.
- Historial de movimientos.
- Descuento automático de productos vendidos.

### M7. Gestión de ventas

- Registro de ventas directas.
- Cobro de citas completadas.
- Venta de productos y servicios.
- Registro de métodos de pago.
- Generación de comprobantes internos.
- Anulación de ventas.

### M8. Gestión de reportes

- Dashboard administrativo.
- Indicadores básicos de gestión.
- Reportes de clientes, empleados, citas, servicios, inventario y ventas.
- Filtros por fechas.
- Exportación de reportes en Excel.

## Roles del sistema

| Rol | Responsabilidad |
| --- | --- |
| Superadministrador | Gestionar barberías, administradores y suscripciones. |
| Administrador | Gestionar los procesos administrativos y operativos de su barbería. |
| Empleado | Gestionar citas, consultar clientes y registrar ventas según los permisos de su rol. |
| Cliente | Gestionar su perfil, vinculación, hijos y citas. |

## Tecnologías

| Tecnología | Uso |
| --- | --- |
| HTML5 | Estructura de la interfaz web. |
| CSS3 | Diseño y presentación visual. |
| JavaScript | Lógica e interacción del sistema. |
| Node.js | Entorno de ejecución del backend. |
| Express.js | Desarrollo del servidor y API REST. |
| MySQL | Gestión de la base de datos relacional. |
| MySQL Workbench | Diseño y administración de la base de datos. |
| JWT | Autenticación y gestión de sesiones. |
| bcrypt | Protección de contraseñas mediante hash. |
| Nodemailer | Envío de correos electrónicos. |
| Postman | Pruebas de la API REST. |
| Git | Control de versiones. |
| GitHub | Alojamiento del código fuente. |

## Arquitectura del sistema

El sistema se desarrollará mediante una arquitectura cliente-servidor, separando la interfaz de usuario, la lógica del negocio y la base de datos.

- Frontend: HTML5, CSS3 y JavaScript.
- Backend: Node.js y Express.js.
- Base de datos: MySQL.
- Comunicación: API REST.

Cada barbería tendrá acceso únicamente a la información correspondiente a su establecimiento.

## Base de datos

El modelo relacional del producto mínimo viable está compuesto por 19 tablas, distribuidas de la siguiente manera:

| Módulo | Cantidad de tablas |
| --- | ---: |
| Usuarios, roles y permisos | 6 |
| Gestión de clientes | 3 |
| Gestión de empleados | 3 |
| Gestión de citas | 2 |
| Gestión de servicios | 1 |
| Gestión de inventario | 2 |
| Gestión de ventas | 2 |
| Gestión de reportes | 0 |
| Total | 19 |

El módulo de reportes utilizará la información almacenada en las tablas de los demás módulos.

## Modelo de negocio

GestorBarber contempla un modelo de software como servicio (SaaS), mediante una suscripción mensual de $20.000 COP por barbería.

La suscripción permitirá acceder a las funcionalidades incluidas en el sistema.

Inicialmente, los pagos de las suscripciones serán gestionados manualmente por el superadministrador.

## Alcance del producto mínimo viable

La primera versión de GestorBarber estará enfocada en las funcionalidades esenciales para la administración de barberías.

Se priorizará la facilidad de uso, la seguridad, la organización de la información y el funcionamiento correcto de los módulos.

Las funcionalidades avanzadas, como las pasarelas de pago, la facturación electrónica, las aplicaciones móviles y las integraciones externas, podrán incorporarse en futuras versiones.

## Fases del proyecto

1. Formulación y estudio de viabilidad.
2. Análisis de requerimientos.
3. Diseño funcional y modelado de la base de datos.
4. Desarrollo del backend.
5. Desarrollo del frontend.
6. Integración de módulos.
7. Pruebas y correcciones.
8. Despliegue y documentación final.

## Estado del proyecto

En etapa de análisis y diseño técnico, con el alcance funcional definido para iniciar el desarrollo del producto mínimo viable.

## Información académica

- Institución: Servicio Nacional de Aprendizaje (SENA).
- Programa: Técnico en Programación de Software.
- Ficha: 3312967.
- Modalidad: Proyecto productivo individual.
- Fecha de inicio: 2 de septiembre de 2026.
- Fecha de finalización: 28 de febrero de 2027.

## Autor

**Yoni Ferney Urrego Graciano**

Aprendiz de Técnico en Programación de Software - SENA.

Medellín, Antioquia, Colombia.

## Licencia

Licencia pendiente de definición.

