import { Link } from 'react-router-dom';

const VERSION = '2027-01-piloto-1';

function PilotBanner() {
  return (
    <p className="legal-banner">
      Borrador operativo del piloto en Querétaro. Conviene revisarlo con un abogado y un contador locales antes de escalar. Versión {VERSION}.
    </p>
  );
}

function LegalNav() {
  return (
    <nav className="legal-nav" aria-label="Documentos legales">
      <Link to="/terminos">Términos</Link>
      <Link to="/privacidad">Privacidad</Link>
      <Link to="/garantia">Garantía</Link>
    </nav>
  );
}

export function LegalFooterLinks() {
  return (
    <div className="legal-footer-links">
      <Link to="/terminos">Términos y Condiciones</Link>
      <Link to="/privacidad">Aviso de Privacidad</Link>
      <Link to="/garantia">Garantía de 30 días</Link>
    </div>
  );
}

export function Terminos() {
  return (
    <main className="page legal-page">
      <p className="eyebrow">Repara24 · Querétaro</p>
      <h1 className="display">Términos y Condiciones</h1>
      <PilotBanner />
      <LegalNav />

      <section className="card stack">
        <h2>1. Quiénes somos</h2>
        <p>Repara24 es una operación piloto de intermediación tecnológica en Querétaro, México. El responsable de la plataforma se identifica como Repara24 / operación piloto en Querétaro. Domicilio fiscal: [Domicilio fiscal]. Contacto: [Correo de contacto ARCO / soporte].</p>
        <p>Estos términos aplican a clientes que piden un servicio y a plomeros independientes que se registran para recibirlo.</p>
      </section>

      <section className="card stack">
        <h2>2. Intermediación tecnológica</h2>
        <p>Repara24 conecta a personas que necesitan plomería con prestadores independientes. La plataforma publica el pedido, muestra un precio de referencia, facilita el seguimiento y resguarda el folio.</p>
        <p>Los plomeros son contratistas independientes. No son empleados de Repara24 ni existe relación laboral bajo la Ley Federal del Trabajo. Cada plomero decide si acepta un pedido, organiza su tiempo y responde por el trabajo que ejecuta.</p>
      </section>

      <section className="card stack">
        <h2>3. Catálogo de precio cerrado</h2>
        <p>El catálogo muestra mano de obra de referencia en pesos mexicanos. El precio publicado cubre el servicio descrito, no un diagnóstico abierto ni trabajos distintos.</p>
        <p>Las refacciones, piezas de reemplazo, IVA y facturación se confirman de forma transparente antes de ejecutar el trabajo. Si hace falta un adicional, se cotiza en la app y el cliente lo aprueba antes de continuar.</p>
      </section>

      <section className="card stack">
        <h2>4. Pagos del piloto</h2>
        <p>En el piloto el cliente puede pagar con transferencia o efectivo al finalizar, o con tarjeta / demo cuando esa opción esté activa. El pedido entra al radar cuando queda confirmado.</p>
        <p>Repara24 puede retener o registrar el cobro según el método elegido. El operador confirma transferencias y cobros en sitio.</p>
      </section>

      <section className="card stack">
        <h2>5. Cancelaciones</h2>
        <p>El cliente puede cancelar mientras el servicio no esté terminado ni confirmado. Si el trabajo ya cerró, corresponde una disputa o un reclamo de garantía, no una cancelación simple.</p>
        <p>Si un plomero ya iba en camino y la cancelación ocurre sin causa clara, el operador puede revisar el caso y dejar constancia en el folio.</p>
      </section>

      <section className="card stack">
        <h2>6. Disputas</h2>
        <p>Si el resultado no coincide con lo acordado, el cliente abre una disputa desde el seguimiento del folio, con una descripción breve. El operador revisa fotos, chat y estado del pedido.</p>
        <p>La resolución puede ser continuar el trabajo, repetir la mano de obra cubierta, ajustar el cobro o cancelar con el registro correspondiente.</p>
      </section>

      <section className="card stack">
        <h2>7. Límite de responsabilidad</h2>
        <p>Repara24 responde por el funcionamiento de la plataforma, la publicación del pedido y el resguardo razonable de los datos del piloto. El plomero independiente responde por la ejecución técnica del servicio que aceptó.</p>
        <p>Repara24 no garantiza tiempos de llegada exactos ni que siempre haya un plomero disponible. El precio de catálogo no cubre daños previos, instalaciones fuera de norma ni trabajos ajenos al folio.</p>
      </section>

      <section className="card stack">
        <h2>8. Plomeros independientes</h2>
        <p>Al registrarte declaras que tu nombre, teléfono, INE o identificación oficial, CLABE y perfil son verdaderos y están a tu nombre. Debes mantener zonas de servicio y disponibilidad al día.</p>
        <p>La comisión piloto es del 10% sobre el precio del servicio, salvo que el operador publique otra tarifa vigente en el panel. Te obligas a honrar la garantía de 30 días de mano de obra en los trabajos que ejecutes con folio Repara24.</p>
        <p>Hay suspensión inmediata si hay datos falsos, maltrato, abandono del servicio, cobro fuera de la plataforma, uso indebido de datos del cliente o incumplimiento grave de la garantía.</p>
      </section>

      <section className="card stack">
        <h2>9. Aceptación</h2>
        <p>Al pedir un servicio o registrarte como plomero, debes aceptar estos términos, el Aviso de Privacidad y la Política de Garantía. Guardamos la fecha y la versión aceptada.</p>
        <p>Ley aplicable: Estados Unidos Mexicanos. Para el piloto, cualquier controversia se atiende primero con el operador de Repara24 en Querétaro.</p>
      </section>
    </main>
  );
}

export function Privacidad() {
  return (
    <main className="page legal-page">
      <p className="eyebrow">LFPDPPP · México</p>
      <h1 className="display">Aviso de Privacidad Integral</h1>
      <PilotBanner />
      <LegalNav />

      <section className="card stack">
        <h2>1. Responsable</h2>
        <p>Repara24 / operación piloto en Querétaro es responsable del tratamiento de datos personales recabados en esta app y en el bot de WhatsApp. Domicilio: [Domicilio fiscal]. Contacto ARCO y soporte: [Correo de contacto ARCO / soporte].</p>
      </section>

      <section className="card stack">
        <h2>2. Datos de clientes</h2>
        <p>Recabamos nombre, teléfono a 10 dígitos, domicilio de servicio y colonia, fotos del problema, mensajes del chat del folio y datos de seguimiento del pedido.</p>
        <p>Si escribes por WhatsApp, también tratamos el número de WhatsApp y el contenido de la conversación necesario para armar el pedido.</p>
      </section>

      <section className="card stack">
        <h2>3. Datos de plomeros</h2>
        <p>Recabamos nombre, teléfono, INE o identificación oficial, CLABE, zonas de servicio, radio, foto de perfil, calificaciones y PIN de acceso. La INE se guarda en almacenamiento privado y no se publica en la vitrina.</p>
      </section>

      <section className="card stack">
        <h2>4. Finalidades primarias</h2>
        <p>Usamos los datos para crear y seguir el folio, contactar al cliente por los canales del pedido, asignar un plomero, mostrar el avance, cobrar o registrar el pago piloto, atender garantía y cumplir obligaciones del servicio.</p>
      </section>

      <section className="card stack">
        <h2>5. Finalidades secundarias</h2>
        <p>Podemos usar datos agregados para mejorar el catálogo, medir tiempos del piloto y calidad del servicio. Si no quieres finalidades secundarias, escribe a [Correo de contacto ARCO / soporte].</p>
      </section>

      <section className="card stack">
        <h2>6. Medidas de seguridad</h2>
        <p>La INE se guarda de forma privada. Los teléfonos se ocultan en el chat del folio. El transporte usa HTTPS cuando el sitio está publicado con certificado. El panel de operador y la app del plomero piden autenticación. Las sesiones de cliente son privadas por folio y teléfono.</p>
      </section>

      <section className="card stack">
        <h2>7. Conservación</h2>
        <p>Conservamos el folio, fotos de evidencia y datos de cobro mientras dure el piloto y el tiempo necesario para garantía, disputas y obligaciones aplicables. Después se bloquean o eliminan cuando ya no hagan falta.</p>
      </section>

      <section className="card stack">
        <h2>8. Derechos ARCO</h2>
        <p>Puedes pedir Acceso, Rectificación, Cancelación u Oposición escribiendo a [Correo de contacto ARCO / soporte], con tu nombre, teléfono, folio si lo tienes y una copia de identificación. Responderemos en los plazos de la LFPDPPP.</p>
        <p>También puedes limitar el uso de tus datos o revocar el consentimiento cuando no exista un deber legal de conservarlos, por ejemplo un folio abierto o una garantía vigente.</p>
      </section>

      <section className="card stack">
        <h2>9. Transferencias</h2>
        <p>Compartimos con el plomero asignado solo lo necesario para llegar y hacer el trabajo: zona, y la dirección exacta cuando acepta. No vendemos bases de datos. Si más adelante usamos un encargado tecnológico, lo haremos con deber de confidencialidad.</p>
      </section>
    </main>
  );
}

export function Garantia() {
  return (
    <main className="page legal-page">
      <p className="eyebrow">Folio Repara24</p>
      <h1 className="display">Garantía de 30 días</h1>
      <PilotBanner />
      <LegalNav />

      <section className="card stack">
        <h2>1. Qué sí cubre</h2>
        <p>Cubre la mano de obra del servicio específico que se ejecutó y quedó documentado con folio Repara24 y foto de cierre. La vigencia es de 30 días naturales contados desde que el trabajo se confirma o se cierra en la app.</p>
      </section>

      <section className="card stack">
        <h2>2. Qué no cubre</h2>
        <p>No cubre refacciones o piezas que haya puesto el cliente, fallas previas en otras tuberías o muebles, mal uso, golpes, ni intervención de un tercero. Tampoco cubre trabajos hechos fuera del folio Repara24.</p>
      </section>

      <section className="card stack">
        <h2>3. Cómo reclamar</h2>
        <p>Dentro de los 30 días, reporta el caso con tu folio y una foto del problema. Puedes hacerlo desde el seguimiento del pedido, por WhatsApp escribiendo garantia o humano, o con el operador del piloto.</p>
        <p>El plomero original regresa sin costo de mano de obra para revisar lo cubierto. Si no puede atender, el operador resuelve por el proceso de disputa o garantía y deja constancia en el folio.</p>
      </section>

      <section className="card stack">
        <h2>4. Relación con el plomero</h2>
        <p>La garantía de mano de obra la honra el plomero independiente que ejecutó el servicio. Repara24 facilita el folio, las fotos y la comunicación para que el reclamo se atienda con orden.</p>
      </section>
    </main>
  );
}
