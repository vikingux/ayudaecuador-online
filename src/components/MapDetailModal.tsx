import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { ENTITY_SECTOR_LABELS, type PreviewCenter } from '../types/sitedeck';
import { INFRA_CATEGORY_LABELS, type InfrastructureReport } from './InfrastructureReportsPanel';
import { acceptedText, CENTER_STATUS, URGENCY_WORDS } from './centerWords';
import { Actions, Button, ButtonLink, CopyButton, Dialog, Facts, List, More, OutLink, Row, Section, Status, Tabs } from './ui/admin';
import RoadNotice from './RoadNotice';
import SecureMessagingPanel from './SecureMessagingPanel';
import { directionsUrl, formatStamp, roadStaleNotice } from '../lib/situation';

export type MapModalSubject =
  | { kind: 'center'; center: PreviewCenter }
  | { kind: 'infra'; report: InfrastructureReport };

interface MapDetailModalProps {
  subject: MapModalSubject | null;
  activeRole: TacticalRoleId;
  infrastructureReports: InfrastructureReport[];
  onClose: () => void;
  onOpenQrPoster?: (center: PreviewCenter) => void;
}

export default function MapDetailModal({
  subject,
  activeRole,
  infrastructureReports,
  onClose,
  onOpenQrPoster,
}: MapDetailModalProps) {
  const [tab, setTab] = useState<'details' | 'message'>('details');

  useEffect(() => {
    setTab('details');
  }, [subject]);

  if (!subject) return null;

  const isCenter = subject.kind === 'center';
  const title = isCenter ? subject.center.name : subject.report.title;
  const targetSlug = isCenter ? subject.center.slug : subject.report.folio;
  const lat = isCenter ? subject.center.latitude : subject.report.latitude;
  const lng = isCenter ? subject.center.longitude : subject.report.longitude;
  const province = isCenter ? subject.center.province : subject.report.province;
  const canton = isCenter ? subject.center.canton : subject.report.canton;
  const shareHash = isCenter ? `#centro-${encodeURIComponent(targetSlug)}` : '#danos';
  const shareUrl = `${window.location.origin}${window.location.pathname}${shareHash}`;

  const summaryText = isCenter
    ? `${subject.center.name} (${subject.center.canton}, ${subject.center.province}) · ${subject.center.address_line} · Horario: ${subject.center.operating_hours} · Coords: ${lat.toFixed(5)}, ${lng.toFixed(5)} · Enlace: ${shareUrl}`
    : `[${subject.report.folio}] ${INFRA_CATEGORY_LABELS[subject.report.category]} (${subject.report.urgency}) — ${subject.report.title}. ${subject.report.canton}, ${subject.report.province}. Coords: ${lat.toFixed(5)}, ${lng.toFixed(5)}. ${shareUrl}`;

  const jsonPayload = JSON.stringify(
    isCenter
      ? { ...subject.center, public_phone: undefined, share_url: shareUrl }
      : { ...subject.report, share_url: shareUrl },
    null,
    2
  );

  const openNeeds = isCenter ? subject.center.needs.filter((n) => n.urgency !== 'cubierta') : [];
  const statusWords = isCenter ? CENTER_STATUS[subject.center.operational_status] : null;

  return (
    <Dialog open onClose={onClose} title={title} width="46rem">
      <Tabs
        label="Ficha"
        value={tab}
        onChange={setTab}
        tabs={[{ id: 'details', label: 'Datos' }, { id: 'message', label: 'Mensaje interno' }]}
      />

      {tab === 'message' ? (
        <SecureMessagingPanel activeRole={activeRole} targetSlug={targetSlug} targetName={title} />
      ) : isCenter ? (
        <>
          <Facts
            items={[
              ['Estado', statusWords && <Status tone={statusWords[1]}>{statusWords[0]}</Status>],
              ['Qué se comprobó', subject.center.confirmation_note],
              ['Dirección', `${subject.center.address_line}. ${canton}, ${province}`],
              ['Horario', subject.center.operating_hours],
              ['Puede recibir', { alta: 'Mucho', media: 'Lo normal', limitada: 'Poco' }[subject.center.capacity_level] ?? subject.center.capacity_level],
              ['Administra', ENTITY_SECTOR_LABELS[subject.center.sector]],
              ['Contacto', 'El teléfono está oculto por seguridad. Usa «Mensaje interno».'],
            ]}
          />
          <Actions>
            <ButtonLink icon={MapPin} href={directionsUrl(lat, lng)} target="_blank" rel="noreferrer">Cómo llegar</ButtonLink>
            {onOpenQrPoster && <Button variant="quiet" onClick={() => onOpenQrPoster(subject.center)}>Cartel con QR</Button>}
          </Actions>
          <RoadNotice province={province} reports={infrastructureReports} />
          <Section title={openNeeds.length ? 'Lo que necesita' : 'Lo que recibe'}>
            {openNeeds.length === 0 ? <p>{acceptedText(subject.center)}. <span className="pub-soft">No hay un pedido vigente: confirma cantidades antes de salir.</span></p> : (
              <List label="Necesidades">
                {openNeeds.map((n) => (
                  <Row key={`${n.category}-${n.item_name}`} title={n.item_name} meta={n.quantity_needed} aside={<Status tone={n.urgency === 'critica' ? 'danger' : 'neutral'}>{URGENCY_WORDS[n.urgency]}</Status>} />
                ))}
              </List>
            )}
          </Section>
          {subject.center.updates.length > 0 && (
            <More summary="Historial">
              <List>{subject.center.updates.map((u, i) => <Row key={i} title={u.message} meta={`${u.type} · ${formatStamp(u.time)}`} />)}</List>
            </More>
          )}
        </>
      ) : (
        <>
          <p className="pub-prose">{subject.report.description}</p>
          <Facts
            items={[
              ['Tipo', INFRA_CATEGORY_LABELS[subject.report.category]],
              ['Estado', subject.report.status.replace(/_/g, ' ')],
              ['Vigencia', roadStaleNotice(subject.report)],
              ['Urgencia', subject.report.urgency],
              ['Lugar', `${canton}, ${province}`],
              ['A cargo', subject.report.assigned_entity || 'Nadie todavía'],
              ['Código', subject.report.folio],
            ]}
          />
          <Actions>
            <ButtonLink variant="quiet" icon={MapPin} href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`} target="_blank" rel="noreferrer">Abrir en Google Maps</ButtonLink>
            {subject.report.evidence_url && <OutLink href={subject.report.evidence_url}>Ver la fuente</OutLink>}
          </Actions>
          <More summary="Historial">
            <List>
              {subject.report.history.map((h, i) => (
                <Row key={i} title={h.note} meta={`${h.status.replace(/_/g, ' ')} · ${new Date(h.timestamp).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' })}`} />
              ))}
            </List>
          </More>
        </>
      )}

      {tab === 'details' && (
        <More summary="Copiar y compartir">
          <Actions>
            <CopyButton value={shareUrl}>Copiar enlace</CopyButton>
            <CopyButton value={summaryText}>Copiar resumen</CopyButton>
            <CopyButton value={`${lat.toFixed(5)}, ${lng.toFixed(5)}`}>Copiar coordenadas</CopyButton>
            <CopyButton value={jsonPayload}>Copiar JSON</CopyButton>
            {isCenter && subject.center.official_source_url && <OutLink href={subject.center.official_source_url}>{subject.center.source_label || 'Fuente oficial'}</OutLink>}
          </Actions>
        </More>
      )}
    </Dialog>
  );
}
