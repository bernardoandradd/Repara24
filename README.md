# Repara24

Plomería de confianza. MVP del piloto en Querétaro.

La app del cliente pide nombre y teléfono a 10 dígitos. Cada cliente solo ve sus propios servicios. El panel de operador y la app del plomero piden autenticación. `/admin` no se anuncia en la vista pública.

## Cómo correrla

```bash
npm install
npm run build
npm start
```

Queda en `http://localhost:3000`.

## Accesos del piloto

- **Admin** (`/admin`): contraseña en `ADMIN_PASSWORD`. Si `NODE_ENV` no es `production` y no hay variable, el servidor acepta `repara24-dev`. En producción, sin `ADMIN_PASSWORD`, el login se rechaza.
- **Plomeros demo** (`/plomero`): teléfono + PIN `1234`.
  - Carlos Méndez · `4428001001`
  - Luis Hernández · `4428001002`
  - Miguel Ángel Soto · `4428001003`
  - Roberto Vargas · `4428001004`

Los plomeros nuevos eligen su PIN de 4 dígitos al registrarse.

## Despliegue

La app es un servidor Node 22 con Express. El build es `npm ci && npm run build` y el arranque es `npm start`. Escucha en `PORT` (3000 si no se define).

Los datos viven en un archivo SQLite (`data/repara24.sqlite`) y las fotos en `uploads/`. En Render puedes usar `render.yaml`, que monta un disco en `/var/data` y guarda ahí la base y las fotos. Railway puede construir el `Dockerfile`. Vercel no encaja bien: necesita un proceso largo y disco persistente, no funciones serverless.

Configura `ADMIN_PASSWORD` en producción. En producción, `WHATSAPP_APP_SECRET` y `OMNICHANNEL_WEBHOOK_SECRET` son obligatorios para los webhooks públicos: si faltan o la firma no es válida, la entrada se rechaza. Desde `/admin` el operador puede capturar leads y pedidos a mano sin esas firmas. El healthcheck es `GET /api/health` y consulta SQLite. El operador autenticado puede descargar un respaldo en `GET /api/admin/backup`.

Sin llaves de Stripe o de IA, el piloto usa el pago demo y el motor local de diagnóstico. Si configuras `OPENAI_API_KEY` o `ANTHROPIC_API_KEY`, el diagnóstico usa ese modelo. Si configuras `STRIPE_SECRET_KEY`, el cobro puede ir por Stripe Checkout en MXN.

## Flujo de prueba

1. En Cliente (`/`), pide un plomero en 3 pasos: elige el servicio con precio cerrado, pon domicilio y teléfono, y confirma con **Tarjeta / Demo** o **Transferencia / Efectivo al finalizar**. Guarda el folio; puedes volver con folio + teléfono desde otro celular.
2. En `/plomero`, entra con `4428001001` y PIN `1234`, ponte en línea, acepta el pedido, avanza el trabajo, manda un adicional si hace falta y sube la foto de cierre.
3. Vuelve a Cliente, sigue el pedido en vivo, aprueba el adicional si lo hubo, confirma el trabajo, califica y revisa el folio de garantía. También puedes cancelar antes de confirmar.
4. En `/admin` entra con la contraseña de operador. En **Leads omnicanal** convierte un lead o crea un pedido manual y mándalo al radar. En **Pagos y Respaldo** marca cobros piloto y SPEI. También puedes cancelar o eliminar un servicio, lead o plomero sin borrar toda la base.

Los documentos de identidad de los plomeros (INE) solo los ve el operador autenticado o el propio plomero.

Los textos legales del piloto están en `/terminos`, `/privacidad` y `/garantia`. Pedir un servicio o registrarse como plomero exige aceptarlos. El bot de WhatsApp y su simulador en `/admin` se explican en `docs/WHATSAPP_BOT_SETUP.md`.

Los datos de prueba se pueden restaurar desde Admin.
