import { TriangleAlert } from 'lucide-react';
import { useOnlineStatus } from '../components/PWAInstallButton';
import { formatWhen, type Layer } from './data';
import { Button, Notice } from './design/ui';

type StatusProps = Omit<Layer, 'items'> & { available: boolean; what: string };

export function ReviewedStatus({ available, failed, retry, savedAt, fromCache, storageFailed, refreshing, what }: StatusProps) {
  const online = useOnlineStatus();
  const tryAgain = online && !refreshing && <div><Button compact variant="quiet" onClick={retry}>Volver a intentar</Button></div>;
  if (!available) {
    if (online && !failed) return null;
    return (
      <Notice tone="warn" icon={TriangleAlert} title={`No hay una copia guardada de ${what}`} live="status">
        <p>{online ? 'No pudimos descargar la lista. Vuelve a intentarlo.' : 'Al recuperar la conexión, intentaremos descargar la lista.'}</p>
        {tryAgain}
      </Notice>
    );
  }

  return (
    <div className="pub-stack">
      {savedAt && <p className="pub-item__meta">Última descarga de {what}: <time dateTime={savedAt}>{formatWhen(savedAt)}</time>.</p>}
      {online && refreshing && <p className="pub-item__meta" role="status">Actualizando la lista…</p>}
      {(!online || (fromCache && !refreshing)) && (
        <Notice tone="warn" icon={TriangleAlert} title="Ves la última lista disponible" live="status">
          <p>Los datos pueden haber cambiado. Confirma antes de ir o de llevar ayuda.</p>
          {tryAgain}
        </Notice>
      )}
      {storageFailed && (
        <Notice tone="warn" title="No pudimos guardar la lista en este dispositivo" live="status">
          <p>Es posible que necesites conexión para volver a consultarla cuando cierres esta página.</p>
        </Notice>
      )}
    </div>
  );
}
