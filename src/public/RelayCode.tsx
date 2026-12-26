import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { TriangleAlert } from 'lucide-react';
import { RELAY_HASH, sealRequest, type RelayRequest } from '../lib/relayPacket';
import { Button, Notice } from './design/ui';

const QUIET = 4;

/** El QR se dibuja siempre negro sobre blanco: en pantalla oscura, muchas cámaras no lo leen al revés. */
function Qr({ packet }: { packet: string }) {
  const link = `${window.location.origin}/#${RELAY_HASH}`;
  const { path, side } = useMemo(() => {
    const { modules } = QRCode.create([{ data: link, mode: 'byte' }, { data: packet, mode: 'numeric' }] as QRCode.QRCodeSegment[], { errorCorrectionLevel: 'L' });
    let path = '';
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
    return { path, side: modules.size + QUIET * 2 };
  }, [link, packet]);
  return (
    <svg className="pub-relay-qr" viewBox={`0 0 ${side} ${side}`} role="img" aria-label="Código QR de tu pedido" data-link={link + packet} shapeRendering="crispEdges">
      <path fill="#fff" d={`M0 0h${side}v${side}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}

/** Muestra el pedido, ya cifrado, para que otra persona lo saque de la zona. */
export default function RelayCode({ request, serverKey, onClose }: { request: RelayRequest; serverKey: string; onClose: () => void }) {
  const [sealed, setSealed] = useState<{ packet: string; cut: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let alive = true;
    sealRequest(serverKey, request).then((s) => alive && setSealed(s), () => alive && setFailed(true));
    return () => { alive = false; };
  }, [serverKey, request]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, []);

  if (failed) {
    return (
      <Notice tone="danger" icon={TriangleAlert} title="No pudimos preparar el código" live="alert">
        <p>Tu pedido sigue guardado y se enviará al volver la señal.</p>
        <div><Button variant="quiet" compact onClick={onClose}>Volver</Button></div>
      </Notice>
    );
  }
  const left = [request.photos.length > 0 && 'las fotos', sealed?.cut && 'una parte de lo que escribiste'].filter(Boolean).join(' ni ');
  return (
    <section className="pub-relay pub-stack" aria-labelledby="relevo-codigo">
      <h2 className="pub-h2" id="relevo-codigo" tabIndex={-1} ref={heading}>Pide que escaneen este código</h2>
      <p>Muéstralo a alguien que vaya a un lugar con señal. Tiene que apuntar con la cámara de su teléfono y abrir el enlace.</p>
      {sealed ? <Qr packet={sealed.packet} /> : <p role="status">Preparando el código…</p>}
      <ul className="pub-notes">
        <li><strong>Esa persona no puede leer tu pedido.</strong> Va cifrado y solo lo abre el equipo.</li>
        {left && <li>En el código no caben {left}. Saldrán de este teléfono cuando tengas señal.</li>}
        <li><strong>Tu pedido va dentro del código, aunque nadie tenga internet.</strong> También sirve una foto.</li>
        <li><strong>Se envía cuando esa persona entra a la página con internet.</strong> Si tiene una foto, abre el enlace desde la foto y pulsa «Llevar el pedido».</li>
        <li>Puedes mostrarlo a varias personas. No se duplica.</li>
        <li>Si a esa persona no le abre la página, que no cierre la pestaña. Funcionará cuando tenga señal.</li>
        <li>Tu pedido sigue guardado aquí. No sabrás si llegó hasta que tengas señal.</li>
      </ul>
      <div><Button variant="quiet" onClick={onClose}>Listo</Button></div>
    </section>
  );
}
