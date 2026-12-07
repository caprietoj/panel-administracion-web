# Gestor de contratos de diseño web

Panel para administrar tus contratos de diseño web. Genera las cuentas de cobro cada mes y suspende el sitio web y los correos de Google Workspace del cliente cuando no paga a tiempo. Cuando registras el pago, los reactiva solo.

## Cómo funciona

```
Día de facturación ──► se genera la cuenta de cobro (y se envía por correo)
        │
        ▼  N días antes del vencimiento ──► recordatorio por correo
        │
Vence el plazo sin pago completo
        │
        ▼
Factura = VENCIDA ──► contrato SUSPENDIDO
                       ├─ Sitio web: kill-switch / Cloudflare DNS / cPanel
                       ├─ Google Workspace: suspende usuarios o la suscripción
                       └─ correo al cliente avisando la suspensión
        │
Registras el pago en el panel
        │
        ▼
Sin facturas vencidas ──► se REACTIVA todo automáticamente
```

El proceso corre al iniciar el servidor y luego cada hora (`INTERVALO_CICLO_MIN`). También puedes lanzarlo con **Ejecutar revisión ahora**, en el Resumen.

- **Suspensión automática:** se revierte sola al pagar.
- **Suspensión manual** (botón *Suspender ahora*): no se revierte sola. La reactivas tú.
- **Abonos parciales:** se aceptan. La factura queda pagada cuando el total abonado cubre el valor.
- **Contratos nuevos:** si registras un contrato después de su día de facturación, la primera cuenta de cobro sale con la fecha de registro. Nunca se cobran meses anteriores al registro.

## Instalación

Requisitos: **Node.js 22.5 o superior**. No necesitas un servidor de base de datos: usa SQLite y guarda todo en `data/gestor.db`.

```bash
npm install
cp .env.example .env      # edita usuario, contraseña, URL_PUBLICA…
npm start                 # http://localhost:3000
```

En producción: un VPS (DigitalOcean, Hetzner, Lightsail…) con `pm2 start src/server.js --name contratos` o Docker (`docker build -t contratos . && docker run -d -p 3000:3000 -v $PWD/data:/app/data --env-file .env contratos`). Ponlo detrás de HTTPS (Caddy o Nginx), en un subdominio como `panel.tudominio.com`.

**Copia de seguridad:** respalda la carpeta `data/`.

## Primeros pasos

1. **Configuración**: escribe tus datos (nombre, C.C./NIT) y agrega tus **medios de pago**: Bancolombia, Nequi, Nu, Daviplata, Davivienda, llave Bre-B, link de pago… Marca uno como preferido y oculta los que no quieras mostrar. Todos los activos aparecen en la cuenta de cobro y en los correos.
2. **Clientes** → *Nuevo cliente*: incluye el email de facturación.
3. **Contratos** → *Nuevo contrato*: valor mensual, día de facturación, días de plazo y los métodos de bloqueo.
4. En el detalle del contrato, pestaña **Instalar bloqueo en el sitio**: copia el código y ponlo en el sitio del cliente.
5. Deja `MODO_SIMULACION=true` mientras pruebas. Cuando Google, Cloudflare o WHM estén listos, cámbialo a `false`.

## Contraseña del panel

La primera contraseña es la de `ADMIN_PASSWORD` en el `.env`. Después cámbiala desde el panel con **Cambiar contraseña** (menú lateral o *Configuración → Seguridad*). Se guarda cifrada (scrypt) en la base de datos y, desde ese momento, reemplaza a la del `.env`. Al cambiarla se cierran las sesiones abiertas en otros dispositivos.

**Si la olvidas:** agrega `RESTABLECER_CLAVE=true` al `.env` y reinicia. Vuelve a valer la clave de `ADMIN_PASSWORD`. Entra, cambia la contraseña y quita esa línea del `.env`.

## Métodos de bloqueo del sitio web

| Método | Cuándo usarlo | Qué hace |
|---|---|---|
| **Kill-switch** (recomendado) | Tienes acceso a los archivos del sitio (WordPress o PHP) | El sitio consulta `/api/estado/<token>` cada 5 min. Si el contrato está suspendido, muestra la página de suspensión (HTTP 503). Si tu panel se cae, el sitio sigue funcionando. |
| **Cloudflare** | El dominio del cliente está en tu cuenta de Cloudflare | Apunta los registros DNS raíz y `www` a la IP de este servidor, que muestra la página de suspensión. Guarda los originales y los restaura al pagar. Requiere `PANEL_HOST` e `IP_SUSPENSION`. |
| **cPanel/WHM** | Alojas al cliente en tu propio WHM o reseller | Llama a `suspendacct` / `unsuspendacct`. |

En WordPress, el archivo va en `wp-content/mu-plugins/`. Los *must-use plugins* no se pueden desactivar desde el escritorio de WordPress.

**Cloudflare:** crea un API Token con permiso *Zone → DNS → Edit*. El *Zone ID* está en la página de resumen del dominio en Cloudflare.

**WHM:** *WHM → Development → Manage API Tokens*. Crea un token con permiso de suspender cuentas.

## Bloqueo de Google Workspace

### Opción A: suspender usuarios (Admin SDK Directory API)
Sirve para cualquier Workspace en el que tengas una cuenta de superadministrador.

1. En [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto y habilita **Admin SDK API**.
2. Crea una **cuenta de servicio** y descarga su clave JSON en `credenciales/google-service-account.json`.
3. Copia el **Client ID** numérico de la cuenta de servicio.
4. En la **consola de administración del cliente** (admin.google.com): *Seguridad → Acceso y control de datos → Controles de API → Delegación de todo el dominio → Añadir*. Pega el Client ID y este alcance:
   `https://www.googleapis.com/auth/admin.directory.user`
5. En el contrato, escribe el dominio y el email del superadmin. **Ese usuario nunca se suspende**: la app lo necesita para reactivar a los demás.

Al suspender, la app guarda qué usuarios desactivó y al pagar reactiva solo esos. Los usuarios que ya estaban suspendidos siguen igual.

> Mientras un usuario está suspendido no puede entrar ni recibir correo. Los mensajes que le envíen rebotan. Avísale al cliente de esto en tu contrato.

### Opción B: suspender la suscripción (Reseller API)
Solo aplica si eres **revendedor oficial de Google Workspace**. Habilita *Google Workspace Reseller API* y concede a la cuenta de servicio, en **tu** consola de revendedor, el alcance `https://www.googleapis.com/auth/apps.order`. Define `GOOGLE_RESELLER_ADMIN` y, en cada contrato, el Customer ID y el Subscription ID.

## Correo (SMTP)

Para enviar cuentas de cobro, recordatorios y avisos de suspensión. Con Google Workspace:
`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, tu email y una **contraseña de aplicación**. Necesitas la verificación en 2 pasos activa.

Sin SMTP la app funciona igual. Las cuentas de cobro se ven, imprimen o guardan en PDF desde el botón **Ver**.

## Probar con otra fecha

Para ver el flujo completo sin esperar días, arranca con una fecha simulada:

```bash
FECHA_HOY=2027-01-15 npm start
```

## Estructura

```
src/server.js          API, sesión, kill-switch público y programador
src/facturacion.js     generación mensual, vencimientos, recordatorios y pagos
src/bloqueo/web.js     kill-switch, Cloudflare, WHM
src/bloqueo/workspace.js  Google Admin SDK / Reseller API
src/cuentaCobro.js     plantilla imprimible de la cuenta de cobro
public/                panel de administración (HTML/CSS/JS sin dependencias)
snippets/              plantillas PHP/WordPress del kill-switch
```

## Nota legal

Antes de activar los bloqueos, incluye en tus contratos una cláusula que autorice la suspensión del servicio por falta de pago y diga en qué plazo ocurre. La nota al pie de la cuenta de cobro es editable en Configuración: ajústala a tu régimen tributario.
