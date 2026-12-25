import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import type { PreviewCenter } from '../types/sitedeck';
import { Actions, Button, CopyButton, Dialog, More, Notice } from './ui/admin';
import { svgToDataUrl } from '../lib/svgToDataUrl';

interface QrPosterResponse {
  center_slug: string;
  center_name: string;
  province: string | null;
  canton: string | null;
  address_line: string | null;
  operating_hours: string | null;
  target_url: string;
  short_url: string;
  external_redir_url?: string | null;
  short_code?: string;
  scan_count?: number;
  utm_whatsapp_example: string;
  source: 'internal_plus_redir' | 'internal_engine';
  phase2_excluded: boolean;
  qr_svg: string;
  barcode_svg?: string;
}

interface QrPosterModalProps {
  center: PreviewCenter | null;
  onClose: () => void;
}

export default function QrPosterModal({ center, onClose }: QrPosterModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<QrPosterResponse | null>(null);

  useEffect(() => {
    if (!center) {
      setData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/integrations/redir/center-qr/${encodeURIComponent(center.slug)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'No se pudo cargar el cartel QR.');
        return json as QrPosterResponse;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error al generar el QR del centro.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [center]);

  if (!center) return null;

  const handleDownloadSvg = (filename: string, svg: string) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Cartel con código QR"
      width="36rem"
      footer={data && !loading && <Button icon={Printer} onClick={() => window.print()}>Imprimir</Button>}
    >
      {loading && <p role="status">Preparando el cartel…</p>}
      {error && <Notice tone="danger" title={error} live="alert" />}
      {!loading && data && (
        <>
          <div data-print className="grid justify-items-center gap-3 rounded-lg border border-[#5f6b7d] p-6 text-center" style={{ background: '#fff', color: '#0e1726' }}>
            <h3 className="text-xl font-bold">{center.name}</h3>
            <p>{center.address_line}. {center.canton}, {center.province}</p>
            <p>{center.operating_hours}</p>
            {data.qr_svg && <img src={svgToDataUrl(data.qr_svg)} alt={`Código QR de ${center.name}`} className="w-52 h-52" />}
            <p className="font-bold">Escanea para ver qué necesita este centro</p>
            <p className="break-all">{data.short_url}</p>
            {data.barcode_svg && <img src={svgToDataUrl(data.barcode_svg)} alt="" className="h-12 w-auto max-w-full object-contain" />}
            <p>Centro verificado en ayudaecuador.online. En una emergencia, llama al 911.</p>
          </div>
          <Actions>
            <CopyButton value={data.short_url}>Copiar enlace</CopyButton>
            <button type="button" className="pub-link" onClick={() => handleDownloadSvg(`qr-${data.center_slug}.svg`, data.qr_svg)}>Descargar QR</button>
            {data.barcode_svg && <button type="button" className="pub-link" onClick={() => handleDownloadSvg(`barcode-${data.center_slug}.svg`, data.barcode_svg!)}>Descargar código de barras</button>}
          </Actions>
          <More summary="Detalles del enlace">
            <p>Lo han escaneado {data.scan_count ?? 0} veces.</p>
            {data.external_redir_url && <p className="break-all">Enlace alterno: {data.external_redir_url}</p>}
          </More>
        </>
      )}
    </Dialog>
  );
}
