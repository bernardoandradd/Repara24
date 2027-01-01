# Bot de WhatsApp de Repara24

El bot vive en el mismo servidor Express y usa la misma base SQLite, los mismos folios, el radar de `/plomero` y el panel `/admin`. Sin llaves de Meta, el piloto sigue funcionando: el operador prueba la conversación en **Simulador Bot WhatsApp**.

## Qué hace el bot

Cada número de WhatsApp tiene una sesión persistente en `whatsapp_sessions` con el paso actual, el borrador del pedido, el folio activo y las fechas.

Comandos en cualquier momento:

- `hola` / `menu`: saludo y lista de los 12 servicios con precio en MXN
- `estado` / `folio`: estatus del pedido activo y enlace de seguimiento
- `cancelar`: cancela el borrador o un pedido todavía cancelable
- `garantia`: explica la garantía de mano de obra de 30 días
- `humano`: escala al operador y deja un lead en `/admin`

Flujo de reserva:

1. Saludo y catálogo. También entiende texto libre, por ejemplo “se tapó mi lavabo”.
2. Descripción del problema. La foto es opcional.
3. Colonia y dirección en Querétaro.
4. Nombre completo.
5. Resumen con precio, ligas a `/terminos`, `/privacidad` y `/garantia`, y pago **Transferencia / Efectivo al finalizar**.
6. Si el cliente responde `SI`, se registra la aceptación legal, se crea el folio real y el pedido sale al radar con `payment_mode: cash_or_transfer` y `payment_status: pending_on_site`.

Cuando un plomero acepta, va en camino, llega o termina un pedido nacido en WhatsApp, el servidor intenta avisar por WhatsApp si `WHATSAPP_TOKEN` está configurado. Si no hay token, el aviso se registra en modo demo y la app no se cae.

## Variables en Railway

Configura estas variables en el servicio de Railway. Stripe sigue siendo opcional.

| Variable | Para qué sirve |
| --- | --- |
| `PUBLIC_BASE_URL` | URL pública, por ejemplo `https://tu-app.up.railway.app`. El bot la usa en el enlace `/?folio=`. |
| `WHATSAPP_VERIFY_TOKEN` | Token que tú inventas. Meta lo manda en la verificación GET del webhook. |
| `WHATSAPP_APP_SECRET` | App Secret de Meta. En producción el POST sin firma válida se rechaza. |
| `WHATSAPP_TOKEN` | Token permanente o de sistema para enviar mensajes por Graph API. |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número de WhatsApp Cloud API. |
| `WHATSAPP_API_VERSION` | Opcional. Si falta, se usa `v21.0`. |
| `ADMIN_PASSWORD` | Obligatoria en producción para `/admin`. |

`WHATSAPP_TOKEN` y `WHATSAPP_PHONE_NUMBER_ID` pueden quedar vacíos durante el piloto. El simulador de `/admin` no las necesita.

## Alta del webhook en Meta

1. Entra a [Meta for Developers](https://developers.facebook.com/) y abre o crea la app de WhatsApp.
2. En **WhatsApp > Configuration**, copia el Phone number ID y genera un token.
3. En **App settings > Basic**, copia el App Secret y guárdalo como `WHATSAPP_APP_SECRET`.
4. En **WhatsApp > Configuration > Webhook**, pulsa Edit.
5. Callback URL: `https://TU-DOMINIO/api/webhooks/whatsapp`
6. Verify token: el mismo valor de `WHATSAPP_VERIFY_TOKEN`.
7. Meta hará `GET /api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`. El servidor responde el `challenge` solo si el token coincide.
8. Suscribe el campo `messages`.
9. Publica la app de Meta o déjala en modo de desarrollo con números de prueba.

En producción, un `POST` sin `X-Hub-Signature-256` válida se rechaza. El simulador autenticado de `/admin` no pasa por esa firma pública.

## Cómo probarlo hoy

1. Entra a `/admin` con la contraseña de operador.
2. Abre **Simulador Bot WhatsApp**.
3. Envía `hola`, luego `se tapó mi lavabo`, describe el problema, pon domicilio y nombre, y responde `SI`.
4. Confirma que el folio aparece en **Pedidos en vivo**.
5. En `/plomero`, entra con un plomero verificado, ponte en línea y acepta el pedido.
6. En el simulador, escribe `estado` para ver el avance.

## Seguridad que se mantiene

- Sesiones privadas de cliente y seguimiento por folio en varios dispositivos
- INE privada
- Límite de intentos con 429
- Revocación inmediata de plomero suspendido
- Validación de fotos por magic bytes
- HSTS y encabezados de seguridad
- Firma de webhooks en producción
