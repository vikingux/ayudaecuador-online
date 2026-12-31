import { Button } from '../design/ui';
import LegalPage, { Items, type LegalSection } from '../LegalPage';
import { LEGAL } from '../legal';
import { GA_ID } from '../../lib/analyticsId';

const correo = <a href={`mailto:${LEGAL.correo}`}>{LEGAL.correo}</a>;
const Sub = ({ children }: { children: string }) => <h3 className="pub-h3">{children}</h3>;

// Este texto describe lo que el código hace hoy. Si cambia qué se guarda, quién lo ve o cuándo se borra, cambia también aquí.
const sections = (onOpenRights: () => void): LegalSection[] => [
  {
    id: 'privacidad-responsable',
    title: 'Quién responde por tus datos',
    body: (
      <>
        <Items>
          <li><strong>Responsable:</strong> {LEGAL.responsable}</li>
          <li><strong>RUC o cédula:</strong> {LEGAL.identificacion}</li>
          <li><strong>Domicilio:</strong> {LEGAL.domicilio}</li>
          <li><strong>Teléfono:</strong> {LEGAL.telefono}</li>
          <li><strong>Correo:</strong> {correo}</li>
          <li><strong>Delegado de protección de datos:</strong> {LEGAL.delegado}</li>
        </Items>
        <p>Seguimos la Ley Orgánica de Protección de Datos Personales del Ecuador (LOPDP) y su Reglamento. Los artículos que citamos sin más son de esa ley.</p>
      </>
    ),
  },
  {
    id: 'privacidad-datos',
    title: 'Qué datos usamos, para qué y quién los ve',
    body: (
      <>
        <p>«El equipo» son las personas con acceso al panel. No todas ven lo mismo: depende de su función.</p>

        <Sub>Pedir ayuda</Sub>
        <Items>
          <li><strong>Datos:</strong> qué pasa, lugar o ubicación exacta, teléfono y, si quieres, detalles y hasta 3 fotos.</li>
          <li><strong>Para qué:</strong> coordinar la ayuda, contactarte y permitirte consultar el estado.</li>
          <li><strong>Consulta privada.</strong> Quien tenga el código y la clave privada puede ver el estado y la fecha de actualización. Al consultar, enviamos ambos al servidor. Junto con el pedido guardamos una huella para comprobar la clave. La app no guarda la clave ni puede recuperarla.</li>
          <li><strong>Respuesta sobre la entrega.</strong> Al marcarse el pedido como resuelto, quien tenga el código y la clave puede indicar si llegó la ayuda y qué sigue faltando. Responder es opcional. La respuesta queda en el pedido privado. La consulta indica si se confirmó la entrega o falta revisarla, sin mostrar los artículos pendientes.</li>
          <li><strong>Quién los ve:</strong> solo administración y coordinación. No se publican.</li>
          <li><strong>Base legal:</strong> tu consentimiento, o proteger la vida de alguien en peligro.</li>
        </Items>

        <Sub>Reportar un daño</Sub>
        <Items>
          <li><strong>Datos:</strong> qué pasa, lugar o ubicación y, si quieres, detalles, teléfono y fotos.</li>
          <li><strong>Para qué:</strong> confirmar el daño y avisar a la gente.</li>
          <li><strong>Quién los ve:</strong> el equipo. Si lo confirma, puede publicar qué pasa, los detalles, la provincia y el lugar. No publica tu teléfono, tus fotos ni tu ubicación exacta.</li>
          <li><strong>Ojo:</strong> el formulario de infraestructura del panel es distinto. Si el equipo aprueba ese reporte o tiene un enlace de respaldo, se ve en público con el punto exacto del mapa.</li>
          <li><strong>Base legal:</strong> tu consentimiento y el interés legítimo de informar sobre riesgos.</li>
        </Items>

        <Sub>Muro «Ya ayudé»</Sub>
        <Items>
          <li><strong>Datos:</strong> tipo de ayuda, texto, provincia, lugar, fotos y, si quieres, tu nombre. Guardamos una huella digital de cada foto para detectar repetidas.</li>
          <li><strong>Para qué:</strong> mostrar cómo se está ayudando.</li>
          <li><strong>Quién los ve:</strong> primero el equipo. Si lo aprueba, cualquiera ve el texto, el lugar, la fecha, las fotos y el nombre que elegiste mostrar. Si marcaste «solo equipo», no se publica.</li>
          <li><strong>Base legal:</strong> tu consentimiento y el de las personas que salen en la foto.</li>
        </Items>

        <Sub>Buscar personas y mascotas</Sub>
        <Items>
          <li><strong>Datos:</strong> nombre, edad, descripción, señas, ropa, zona, fecha, foto y un detalle secreto si lo das. También tu nombre y contacto. Si pides verificar un caso: tu relación, una prueba, tu nombre y tu contacto.</li>
          <li><strong>Para qué:</strong> reunir a personas y mascotas con los suyos, y evitar engaños.</li>
          <li><strong>Quién los ve:</strong> primero, revisores autorizados. Si aprueban la ficha de un adulto, cualquiera ve el primer nombre y una inicial, edad, descripción, señas, ropa, zona y fecha. La foto de una persona no se publica. La de una mascota sí puede publicarse.</li>
          <li><strong>Nunca se publica:</strong> tu nombre como reportante, tu contacto ni el detalle secreto.</li>
          <li><strong>Base legal:</strong> tu consentimiento por tus datos. Por los de la persona buscada, proteger su vida cuando no puede dar su permiso.</li>
        </Items>
        <p>Las fichas de niñas, niños y adolescentes se explican en la sección 4.</p>

        <Sub>Avisos de testigos</Sub>
        <Items>
          <li><strong>Datos:</strong> zona general, cuándo fue y una prenda y su color. No pedimos tu nombre, tu contacto ni fotos.</li>
          <li><strong>Para qué:</strong> dar una pista a quienes buscan a una persona.</li>
          <li><strong>Quién los ve:</strong> solo el equipo receptor que te muestra el formulario antes de enviar. No se publican. Puedes retirar el aviso con tu comprobante.</li>
          <li><strong>Base legal:</strong> tu consentimiento.</li>
        </Items>

        <Sub>Voluntarios</Sub>
        <Items>
          <li><strong>Datos:</strong> nombre, correo o WhatsApp, provincia y, si quieres, cantón, organización, habilidades y horario. También las actividades que registras.</li>
          <li><strong>Para qué:</strong> organizar el voluntariado.</li>
          <li><strong>Quién los ve:</strong> primero, el equipo. Si aprueba tu inscripción, cualquiera ve tu primer nombre y una inicial, código, provincia, cantón, organización, habilidades, horario y horas. Tus actividades se ven cuando el equipo las valida. Tu contacto no se publica.</li>
          <li><strong>Base legal:</strong> tu consentimiento.</li>
        </Items>

        <Sub>Donaciones de bienes</Sub>
        <Items>
          <li><strong>Datos:</strong> qué donas, cantidad, provincia, centro y, si quieres, tu nombre. Si la registras en el panel, también un contacto. La lista de tus donaciones queda solo en tu teléfono. Al entregar: nombre de quien recibe, una nota, si hubo firma y la huella de una foto.</li>
          <li><strong>Para qué:</strong> coordinar y seguir la entrega.</li>
          <li><strong>Quién los ve:</strong> el equipo. Cuando el centro confirma que recibió, la donación sale en público. Tu nombre solo aparece si lo pediste; si no, dice «Anónimo».</li>
          <li><strong>Base legal:</strong> tu consentimiento y el interés legítimo de rendir cuentas.</li>
        </Items>

        <Sub>Entidades y centros de acopio</Sub>
        <Items>
          <li><strong>Datos:</strong> nombre, dirección, representante, contacto y RUC o cédula. Del RUC o cédula guardamos una huella digital y los 4 últimos números. Los documentos no se suben: solo su nombre y su huella.</li>
          <li><strong>Para qué:</strong> comprobar quién recibe donaciones.</li>
          <li><strong>Quién los ve:</strong> el equipo. Si se verifica, cualquiera ve los datos del centro y el primer nombre y una inicial del representante.</li>
          <li><strong>Base legal:</strong> tu consentimiento y el interés legítimo de evitar fraudes.</li>
        </Items>

        <Sub>Mensajes del panel</Sub>
        <Items>
          <li><strong>Datos:</strong> nombre, organización, mensajes y cédula o RUC. De la cédula o RUC guardamos una huella digital y los 4 últimos números.</li>
          <li><strong>Para qué:</strong> hablar con centros y saber quién escribe. No comprobamos la cédula con el Registro Civil.</li>
          <li><strong>Quién los ve:</strong> tú, el equipo y quienes gestionan centros. No los uses para contar secretos.</li>
          <li><strong>Base legal:</strong> tu consentimiento y el interés legítimo de evitar abusos.</li>
        </Items>

        <Sub>Publicaciones, rumores e ideas</Sub>
        <Items>
          <li><strong>Datos:</strong> el enlace, texto o imagen que envías y, en algunos casos, tu nombre o un contacto.</li>
          <li><strong>Para qué:</strong> revisar información útil y desmentir rumores.</li>
          <li><strong>Quién los ve:</strong> el equipo y, si lo aprueba, el público. Si pones tu nombre en una idea, sale junto a ella.</li>
          <li><strong>Base legal:</strong> tu consentimiento y el interés legítimo de informar.</li>
        </Items>

        <Sub>Seguridad del sitio</Sub>
        <Items>
          <li><strong>Datos:</strong> tu dirección IP, por poco tiempo y en memoria, para frenar envíos masivos. En algunas acciones guardamos un registro con parte de la IP, el navegador, el rol, un nombre corto y qué se hizo. En las búsquedas de personas guardamos un código calculado con la IP.</li>
          <li><strong>Para qué:</strong> evitar abusos y saber quién cambió qué.</li>
          <li><strong>Quién los ve:</strong> miembros autorizados del equipo.</li>
          <li><strong>Base legal:</strong> interés legítimo en cuidar el servicio y a sus usuarios.</li>
        </Items>

        <p>Los campos opcionales puedes dejarlos vacíos. Si falta un dato obligatorio, no podremos recibir el formulario. Si un dato está mal, la ayuda puede ir a otro lugar. Si estás en peligro, no dependas del formulario: llama al 911.</p>
      </>
    ),
  },
  {
    id: 'privacidad-salud',
    title: 'Salud y otros datos sensibles',
    body: (
      <>
        <p>No te pedimos una historia clínica. Pero puedes contar algo de salud en un pedido o en la ficha de una persona, por ejemplo un medicamento o una discapacidad.</p>
        <p>Escribe solo lo necesario para ayudar. La ley pide tu consentimiento explícito para usar datos sensibles. Hay excepciones, como proteger la vida de alguien que no puede darlo (artículo 26).</p>
        <p>Si das datos de otra persona, pídele permiso cuando sea posible.</p>
      </>
    ),
  },
  {
    // Describe el comportamiento actual de mayReadCase (server/reunificationStore.ts).
    id: 'privacidad-menores',
    title: 'Niñas, niños y adolescentes',
    body: (
      <>
        <p><strong>La ficha de búsqueda de un menor de edad nunca se publica.</strong> Solo la ve administración, aunque ya esté revisada. No sale en la lista, en las búsquedas ni en los datos abiertos.</p>
        <p>No acepta fotos y no se envía a ninguna inteligencia artificial. La entrega se coordina en persona con la Dinapen o la autoridad competente.</p>
        <p>Para registrarla, el formulario pide declarar que eres su representante legal o una autoridad. Si quieres retirarla, escribe a {correo}.</p>
        <p>Desde los 15 años, un adolescente puede dar su consentimiento y ejercer sus derechos. Si tiene menos de 15, lo hace quien lo representa (artículos 21 y 24). Para datos sensibles de cualquier menor de edad, el Reglamento pide la autorización del representante (artículo 19).</p>
        <p>En el muro, evita fotos donde se reconozca a menores de edad.</p>
      </>
    ),
  },
  {
    id: 'privacidad-consentimiento',
    title: 'Tu consentimiento y cómo retirarlo',
    body: (
      <>
        <p>Cuando usamos tus datos con tu permiso, puedes retirarlo en cualquier momento, gratis y sin explicar por qué (artículo 8). Escribe a {correo} y di qué quieres retirar.</p>
        <p>Dejaremos de usar esos datos, salvo que la ley nos obligue o permita conservarlos. Lo que se hizo antes con tu permiso sigue siendo válido.</p>
        <p>Si usamos tus datos por interés legítimo, puedes oponerte. Si quieres saber cómo evaluamos ese interés, pregúntanos.</p>
      </>
    ),
  },
  {
    id: 'privacidad-terceros',
    title: 'Con quién se comparten',
    body: (
      <>
        <p><strong>No vendemos tus datos ni los usamos para publicidad.</strong> Pueden recibirlos:</p>
        <Items>
          <li><strong>El público,</strong> solo lo que decimos en la sección 2. También sale por nuestros enlaces de datos abiertos, así que otros sitios pueden copiarlo.</li>
          <li><strong>El proveedor del servidor:</strong> {LEGAL.servidorProveedor}. Guarda los datos por encargo nuestro.</li>
          <li><strong>Mapas:</strong> OpenStreetMap recibe tu IP y la zona que miras cuando abres un mapa.</li>
          {GA_ID && <li><strong>Google Analytics:</strong> solo si aceptas que contemos tu visita. Recibe las páginas que abres, los pasos que tocas en un formulario, el sitio desde el que llegaste, tu tipo de teléfono y una ubicación aproximada que calcula con tu conexión. No recibe lo que escribes, qué ayuda pides, tus fotos, tu teléfono, tu ubicación exacta ni tus códigos. No se usa en la búsqueda de personas, en la consulta de un pedido ni en el panel.</li>}
          <li><strong>Autoridades o equipos de rescate,</strong> si la ley lo exige o hace falta para proteger una vida.</li>
        </Items>
        <p>La app también puede conectarse a estos servicios. Activos hoy: {LEGAL.serviciosActivos}.</p>
        <Items>
          <li><strong>Google Gemini</strong> (inteligencia artificial): solo la usa el equipo. Puede recibir preguntas sobre donaciones, notas de campo, noticias o imágenes por verificar y datos de una entidad, como su nombre y dirección. No le enviamos el RUC ni la cédula de la entidad. En las búsquedas solo se usa para mascotas y cuando una persona del equipo lo autoriza cada vez: recibe la foto de la mascota y rasgos como el color. Nunca recibe fichas de personas.</li>
          <li><strong>Consulta de RUC:</strong> recibe el RUC o la cédula que se quiere comprobar.</li>
          <li><strong>Enlaces cortos:</strong> recibe el enlace, el código de la donación y el nombre del centro.</li>
        </Items>
        <p>Si tocas «Cómo llegar», WhatsApp u otro enlace, sales de la app. Desde ahí valen las reglas de ese sitio.</p>
      </>
    ),
  },
  {
    id: 'privacidad-internacional',
    title: 'Datos fuera del Ecuador',
    body: (
      <>
        <p>El servidor está en: {LEGAL.servidorPais}. OpenStreetMap y Google también pueden tratar datos fuera del Ecuador.</p>
        <p>La ley permite enviar datos a otro país si este los protege de forma adecuada, si hay garantías suficientes o en los casos especiales que ella señala (artículos 55 a 57 y 60). En nuestro caso: {LEGAL.garantias}.</p>
      </>
    ),
  },
  {
    id: 'privacidad-tiempo',
    title: 'Cuánto tiempo los guardamos',
    body: (
      <>
        <p>La ley pide guardar los datos solo el tiempo necesario. Hoy esto es lo que hace la app:</p>
        <Items>
          <li><strong>Fichas de personas y mascotas, y sus solicitudes:</strong> tienen fecha de vencimiento desde que se crean. Lo normal son 60 días y nunca más de 180. Al vencer salen de la app. La copia del servidor puede tardar más en borrarse.</li>
          <li><strong>Avisos de testigos:</strong> 24 horas.</li>
          <li><strong>Pedidos, reportes y muro:</strong> no tienen borrado automático. El equipo puede archivar los pedidos y reportes, pero se conservan, con el registro de quién cambió su estado. Se borran si tú lo pides. Al borrarlos se borran también sus fotos. Queda solo su código y una clave al azar, para que un teléfono que lo vuelva a enviar tarde no lo cree otra vez. Si un reporte ya se publicó, su publicación se retira aparte.</li>
          <li><strong>Voluntarios, donaciones, entidades, infraestructura, mensajes, publicaciones y registros de seguridad:</strong> tampoco tienen borrado automático. Los conservamos para llevar el control de qué se necesitó, qué se hizo y quién lo revisó. Puedes pedirnos el borrado de tus datos.</li>
          <li><strong>Copias de respaldo:</strong> si existen, un dato borrado puede seguir en ellas hasta que se reemplacen.</li>
        </Items>
        <p>No te prometemos un plazo que la app todavía no cumple sola. Si quieres que borremos algo antes, pídelo.</p>
      </>
    ),
  },
  {
    id: 'privacidad-telefono',
    title: 'Lo que queda en tu teléfono',
    body: (
      <>
        <p>{GA_ID
          ? 'No usamos cookies de publicidad. Si aceptas que contemos tu visita, Google Analytics guarda cookies de estadística hasta 90 días. Si dices que no, o no contestas, no se guardan. Puedes cambiar tu respuesta al final de cada página. También hay cookies de sesión para el equipo: duran hasta 12 horas.'
          : 'No usamos cookies de publicidad ni de estadística. Solo hay cookies de sesión para el equipo: duran hasta 12 horas.'} Cuando alguien del equipo entra con su cuenta, guardamos su nombre en la sesión y en el registro de los cambios que hace.</p>
        <Items>
          <li>Si eliges guardar el estado de un pedido, se conserva una sola copia cifrada en este dispositivo. La hora de consulta se guarda sin cifrar para controlar el plazo de 24 horas. Al vencer, la app descarta la copia la próxima vez que la comprueba. Puedes borrarla antes en «Consultar mi pedido».</li>
          <li>Tu navegador guarda preferencias, como la pantalla oscura, y datos públicos para usar la app sin internet.</li>
          <li>Mientras llenas un formulario nuevo, el texto, el teléfono y la ubicación se conservan en la pestaña para que puedas volver. Las fotos no se guardan en esa copia temporal.</li>
          <li>Si pulsas «Guardar borrador», el texto, el teléfono, la ubicación y las fotos que hayas agregado se guardan cifrados en este navegador, incluso si cierras la pestaña. La clave de cifrado del borrador queda en el mismo navegador. Cualquiera que lo use puede abrir el borrador. Si compartes el dispositivo, evita guardarlo o bórralo al terminar.</li>
          <li>Puedes guardar un borrador de pedido y otro de reporte. No se envían al recuperar la señal. Vuelve al formulario para continuar o pulsa «Borrar borrador» y confirma. Si decides enviarlo, debes aceptar el uso de tus datos. Al confirmar la entrega o guardar el envío pendiente, la app elimina el borrador que abriste.</li>
          <li>Si envías un pedido o reporte y no se confirma que llegó, se guarda cifrado en este navegador y se envía al volver la señal. Incluye el teléfono, la ubicación y las fotos que agregaste. La clave de cifrado de esa copia se guarda en el mismo navegador. La clave privada para consultar el pedido no se guarda.</li>
          <li>Cualquiera que use este navegador puede abrir esa copia: ver los avisos y los códigos, enviar o borrar lo pendiente y abrir el texto de un envío rechazado para corregirlo. Si compartes el teléfono, puedes borrarla en el mismo aviso.</li>
          <li>Lo que falta enviar no vence: la copia queda hasta que se confirme la entrega o la borres. También se pierde si borras los datos del navegador, o si el navegador borra los del sitio para liberar espacio o por falta de uso. Al confirmarse la entrega se borra el contenido y queda solo el código, hasta que pulses «Ya lo anoté».</li>
          <li>Si ya tenías envíos pendientes de la versión anterior, la aplicación los cifra en el mismo navegador y los envía igual. Si el navegador no puede cifrarlos, los conserva como estaban hasta enviarlos. Borrar la copia del dispositivo detiene los reintentos. No retira un envío que ya recibió el equipo.</li>
          <li>Si pides que otra persona lleve tu pedido, va cifrado en un código: su teléfono lo guarda hasta entregarlo, máximo 7 días, y no puede leerlo. No incluye tus fotos. Borrar tu copia no lo detiene.</li>
          <li>Si usas el panel sin conexión, algunos formularios esperan en el teléfono hasta enviarse, con los datos que escribiste.</li>
          <li>Si buscas centros cercanos, tu ubicación no sale de tu teléfono.</li>
        </Items>
        <p>Si compartes el teléfono, borra los datos del sitio en tu navegador al terminar.</p>
      </>
    ),
  },
  {
    id: 'privacidad-seguridad',
    title: 'Cómo los cuidamos',
    body: (
      <>
        <Items>
          <li>Los datos privados piden entrar con una cuenta y cada función ve solo una parte.</li>
          <li>Cuando el servidor tiene activada su clave de cifrado, los pedidos, los reportes, el muro, sus fotos, las solicitudes de derechos y los registros del panel (voluntarios, donaciones, entidades, infraestructura, mensajes, publicaciones y búsquedas) se guardan cifrados. En <button type="button" className="pub-link" onClick={onOpenRights}>Tus datos y derechos</button> dice si está activada hoy.</li>
          <li>Tienen además un cifrado propio: el contacto de voluntarios, donantes y entidades. En las búsquedas: el nombre completo, el nombre y contacto de quien reporta, el detalle secreto y las pruebas.</li>
          <li><strong>El cifrado protege los archivos guardados.</strong> El equipo autorizado sí puede leer los datos, y sin esa clave activada se guardan sin cifrar.</li>
          <li>Cuando subes una foto desde la app, tu teléfono la reduce y le quita los datos ocultos, como la ubicación. Lo que se ve en la foto no cambia.</li>
        </Items>
        <p>Ningún sistema es totalmente seguro. Envía solo lo necesario.</p>
      </>
    ),
  },
  {
    id: 'privacidad-incidentes',
    title: 'Si hay una filtración',
    body: (
      <>
        <p>La ley nos obliga a avisar a la autoridad de protección de datos y a la de telecomunicaciones a más tardar en 5 días hábiles desde que lo sepamos, salvo que sea improbable que haya riesgo para las personas (artículo 43).</p>
        <p>Si hay riesgo para tus derechos, también debemos avisarte a ti, a más tardar en 3 días hábiles desde que conozcamos ese riesgo (artículo 46).</p>
        <p>Si crees que se filtró algo, escribe ya a {correo}.</p>
      </>
    ),
  },
  {
    id: 'privacidad-derechos',
    title: 'Tus derechos',
    body: (
      <>
        <Items>
          <li><strong>Acceso:</strong> saber qué datos tuyos tenemos y recibirlos (artículo 13).</li>
          <li><strong>Rectificación y actualización:</strong> corregir lo que está mal o viejo (artículo 14).</li>
          <li><strong>Eliminación:</strong> pedir que los borremos (artículo 15).</li>
          <li><strong>Oposición:</strong> pedir que no los usemos para algo, en los casos de la ley (artículo 16).</li>
          <li><strong>Portabilidad:</strong> recibirlos en un formato que puedas llevar a otro lado (artículo 17).</li>
          <li><strong>Suspensión:</strong> pedir que dejemos de usarlos por un tiempo, por ejemplo mientras se revisa si son correctos (artículo 19).</li>
          <li><strong>No depender solo de una máquina:</strong> pedir explicación y revisión si una decisión automática te afecta (artículo 20). La app sugiere coincidencias y prioridades, pero las fichas y las entregas las revisa una persona.</li>
        </Items>

        <Sub>Cómo pedirlo</Sub>
        <p><strong>Usa el formulario o escribe a {correo}.</strong> Es gratis. Di tu nombre, qué derecho quieres usar, sobre qué datos y tu código si lo tienes. Te pediremos comprobar que eres tú o que representas a esa persona. No mandes tu cédula en el primer mensaje.</p>
        <p>El formulario guarda tu solicitud y te da un código. Solo la ve administración, que te responde al correo que escribas. Guardamos la solicitud y lo que se hizo para poder demostrar que la atendimos.</p>
        <div><Button variant="quiet" onClick={onOpenRights}>Abrir el formulario de derechos</Button></div>

        <Sub>Cuándo te respondemos</Sub>
        <p>La ley nos da 10 días hábiles para contestar y resolver un pedido directo (artículo 62). Para acceso, rectificación, actualización, eliminación y oposición señala 15 días (artículos 13 a 16). Tomaremos el que se cumpla primero.</p>
        <p>Hay casos en que la ley permite no borrar o no entregar un dato (artículo 18). Si pasa, te diremos por qué.</p>
      </>
    ),
  },
  {
    id: 'privacidad-reclamo',
    title: 'Si no te respondemos',
    body: (
      <p>
        Si no contestamos o no estás de acuerdo, puedes reclamar ante la Superintendencia de Protección de Datos Personales (artículo 64). Usa los formularios de su sitio:{' '}
        <a href="https://www.spdp.gob.ec" target="_blank" rel="noreferrer">www.spdp.gob.ec</a>. Guarda una copia de lo que nos enviaste.
      </p>
    ),
  },
  {
    id: 'privacidad-cambios',
    title: 'Cambios',
    body: (
      <p>Si cambiamos esta política, pondremos aquí la nueva versión y su fecha. Si queremos usar tus datos para algo distinto y hace falta tu permiso, te lo pediremos antes.</p>
    ),
  },
];

export default function Privacidad({ onOpenRights }: { onOpenRights: () => void }) {
  return (
    <LegalPage
      title="Política de privacidad"
      lead="Qué hacemos con tus datos, quién los ve y cómo pedir que los borremos."
      summary={[
        'Los pedidos de ayuda no se publican. Los ve el equipo de coordinación.',
        'Otras cosas sí pueden ser públicas: el muro, daños confirmados, fichas de búsqueda, voluntarios aprobados y donaciones recibidas.',
        <><strong>La ficha de un menor de edad nunca se publica</strong> ni acepta fotos.</>,
        'Casi nada se borra solo todavía. Puedes pedir que lo borremos.',
        'No vendemos tus datos ni usamos cookies de publicidad.',
        <>Para ver, corregir o borrar tus datos, usa el formulario de «Tus derechos» o escribe a {correo}.</>,
      ]}
      sections={sections(onOpenRights)}
    />
  );
}
