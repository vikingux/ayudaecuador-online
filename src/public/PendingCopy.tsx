import { useState, type ReactNode } from 'react';
import { Button } from './design/ui';
import { removePending } from './pending';

/** Borra la copia. Si no se puede, sigue en la lista y el aviso de almacenamiento lo dice. */
export const forget = (key: string) => void removePending(key).catch(() => {});

/** Todo aviso de que quedó una copia en el teléfono dice quién puede abrirla y permite borrarla ahí mismo. */
export default function PendingCopy({ id, children }: { id: string; children?: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <p>Cualquiera que use este navegador puede abrir esa copia. {confirming && 'Borrarla no retira un envío que el equipo ya recibió.'}</p>
      {confirming ? (
        <div className="pub-pair">
          <Button variant="quiet" compact onClick={() => forget(id)}>Sí, borrar y detener reintentos</Button>
          <Button variant="quiet" compact onClick={() => setConfirming(false)}>No borrar</Button>
        </div>
      ) : (
        <div className="pub-pair">
          {children}
          <Button variant="quiet" compact onClick={() => setConfirming(true)}>Borrar</Button>
        </div>
      )}
    </>
  );
}
