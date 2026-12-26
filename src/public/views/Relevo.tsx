import { useEffect, useState } from 'react';
import { Check, TriangleAlert } from 'lucide-react';
import { parsePacket } from '../../lib/relayPacket';
import CarriedRequests from '../CarriedRequests';
import { Button, ButtonLink, Call911, Notice } from '../design/ui';
import { carry, useRelay } from '../relay';

/** Alguien escaneó el código de otra persona: decide si lo lleva. */
function Offer({ packet }: { packet: string }) {
  const [valid, setValid] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    parsePacket(packet).then((p) => alive && setValid(p !== null), () => alive && setValid(false));
    return () => { alive = false; };
  }, [packet]);

  // Al aceptarlo, el pedido sale de la dirección: no queda en el historial ni se comparte sin querer.
  const accept = async () => {
    if (await carry(packet)) window.location.replace('#relevo');
    else setFailed(true);
  };

  if (valid === null) return <h1 className="pub-h1" tabIndex={-1}>Revisando el código…</h1>;
  if (!valid) {
    return (
      <>
        <h1 className="pub-h1" tabIndex={-1}>El código está incompleto</h1>
        <p>Escanéalo otra vez. Acércate un poco más, sin reflejos en la pantalla, y que se vea entero.</p>
        <div><ButtonLink variant="quiet" href="#relevo">Cómo funciona</ButtonLink></div>
      </>
    );
  }
  return (
    <>
      <h1 className="pub-h1" tabIndex={-1}>¿Llevas este pedido de ayuda?</h1>
      <p>Es de alguien que no tiene señal. Tu teléfono lo guarda y lo envía al equipo cuando encuentres internet.</p>
      <ul className="pub-notes">
        <li><strong>No puedes leerlo.</strong> Va cifrado, para cuidar los datos de esa persona.</li>
        <li>Casi no ocupa espacio ni gasta datos.</li>
        <li><strong>Cuando tengas internet, vuelve a entrar a esta página.</strong> Se envía solo. Si no entras, no se envía.</li>
      </ul>
      {failed && (
        <Notice tone="danger" icon={TriangleAlert} title="No pudimos guardarlo en este teléfono" live="alert">
          <p>Deja esta pestaña abierta y pulsa «Llevar el pedido» cuando tengas señal.</p>
        </Notice>
      )}
      <div className="pub-pair">
        <Button onClick={() => void accept()}>Llevar el pedido</Button>
        <ButtonLink variant="quiet" href="#">Ahora no</ButtonLink>
      </div>
      <p><strong>Esto no avisa al ECU 911.</strong> Si hay peligro, llamen ahora. La llamada puede funcionar sin internet.</p>
      <div><Call911 /></div>
    </>
  );
}

function HowTo() {
  const { items, delivered, serverKey } = useRelay();
  const [ready] = useState(() => Boolean(navigator.serviceWorker?.controller));
  if (items.length || delivered) {
    return (
      <>
        <h1 className="pub-h1" tabIndex={-1}>Gracias por ayudar a que llegue</h1>
        <CarriedRequests />
        {items.length > 0 && <p>¿Hay más personas sin señal? Escanea también sus códigos antes de salir.</p>}
      </>
    );
  }
  return (
    <>
      <h1 className="pub-h1" tabIndex={-1}>Lleva pedidos de ayuda</h1>
      <p>Si vas a un lugar sin señal, puedes sacar los pedidos de la gente en tu teléfono. Nadie necesita internet para pasártelos.</p>
      {serverKey ? (
        <>
          <ol className="pub-notes">
            <li><strong>Antes de ir,</strong> abre esta página con internet. Así funcionará allá sin señal.</li>
            <li><strong>Allá,</strong> cada persona escribe su pedido en «Necesito ayuda», en su teléfono, y pulsa «Que otra persona lo lleve». Escanea su código y pulsa «Llevar el pedido», o tómale una foto.</li>
            <li><strong>Al volver,</strong> entra a esta página con internet y los pedidos se envían solos. Si tomaste una foto, abre el enlace desde la foto y pulsa «Llevar el pedido». Si no entras, no se envían.</li>
          </ol>
          {ready && <Notice tone="success" icon={Check} title="Tu teléfono está listo"><p>Ya puede abrir esta página sin señal.</p></Notice>}
          <section className="pub-stack" aria-labelledby="relevo-alcance">
            <h2 className="pub-h2" id="relevo-alcance">Qué hace y qué no hace</h2>
            <ul className="pub-notes">
              <li><strong>Pasa pedidos de un teléfono a otro sin internet.</strong> El pedido va dentro del código, también en una foto.</li>
              <li><strong>No crea señal.</strong> Si nadie sale a un lugar con internet, el pedido no llega.</li>
              <li><strong>No lleva fotos adjuntas ni textos muy largos.</strong> Salen del teléfono de quien pidió ayuda cuando recupere la señal.</li>
              <li><strong>No avisa al ECU 911.</strong> Si hay peligro, llamen ahora.</li>
            </ul>
          </section>
          <p>Los pedidos van cifrados: tú no puedes leerlos. Se borran de tu teléfono al entregarlos, o a los 7 días.</p>
          <p>¿La ayuda la necesitas tú? Los pasos están en <a href="#ayuda">Necesito ayuda</a>.</p>
        </>
      ) : <Notice tone="info" title="Todavía no está disponible"><p>Abre esta página con internet para comprobarlo otra vez.</p></Notice>}
    </>
  );
}

export default function Relevo({ packet }: { packet?: string }) {
  return <div className="pub-stack pub-stack--loose pub-prose">{packet ? <Offer packet={packet} /> : <HowTo />}</div>;
}
