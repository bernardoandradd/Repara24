# Repara24

Plomería de confianza. MVP del piloto en Querétaro.

La app abre sin registro. Arriba y abajo puedes cambiar entre **Cliente**, **Plomero** y **Admin** para probar el flujo completo en el teléfono.

## Cómo correrla

```bash
npm install
npm run build
npm start
```

Queda en `http://localhost:3000`.

## Despliegue

La app es un servidor Node 22 con Express. El build es `npm ci && npm run build` y el arranque es `npm start`. Escucha en `PORT` (3000 si no se define).

Los datos viven en un archivo SQLite (`data/repara24.sqlite`) y las fotos en `uploads/`. En Render puedes usar `render.yaml`, que monta un disco en `/var/data` y guarda ahí la base y las fotos. Railway puede construir el `Dockerfile`. Vercel no encaja bien: necesita un proceso largo y disco persistente, no funciones serverless.

Sin llaves de Stripe o de IA, el piloto usa el pago demo y el motor local de diagnóstico. Si configuras `OPENAI_API_KEY` o `ANTHROPIC_API_KEY`, el diagnóstico usa ese modelo. Si configuras `STRIPE_SECRET_KEY`, el cobro puede ir por Stripe Checkout en MXN.

## Flujo de prueba

1. En Cliente, pide un plomero, marca el pin en Zibatá, describe el problema, contesta el diagnóstico, sube una foto y paga con **Pagar ahora (Modo Piloto / Demo)**.
2. Cambia a Plomero, entra como Carlos Méndez, acepta el servicio, avanza el trabajo, manda un adicional si hace falta y sube la foto de cierre.
3. Vuelve a Cliente, aprueba el adicional si lo hubo, confirma el trabajo, califica y revisa el folio de garantía.
4. En Admin revisa comisiones, catálogo, verificación, disputas, SPEI y la pestaña Omnicanal.

Los datos de prueba se pueden restaurar desde Admin.
