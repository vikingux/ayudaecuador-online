import { type Express } from 'express';
import {
  type EmergencySourceRef,
  FACT_CHECK_VERDICT_LABELS,
  type FactCheckAiAnalysis,
  type NeedCategory,
} from '../../src/types/sitedeck.ts';
import { requireRole, resolveActor } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import {
  computeContentSha256,
  createEmergency,
  createFactCheck,
  getActiveValidatedEmergencies,
  getEmergencyById,
  getFactCheckById,
  isValidAlertLevel,
  isValidEmergencyStatus,
  isValidEmergencyType,
  isValidMediaKind,
  isValidVerdict,
  listEmergencies,
  listFactChecks,
  reviewFactCheck,
  updateEmergencyStatus,
} from '../editorialStore.ts';
import { getGeminiClient } from '../geminiClient.ts';
import { withoutMetadata } from '../photoMetadata.ts';
import { asNumber, asText } from '../plainText.ts';
import { validateSafeExternalUrlWithDns, validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { EDITORIAL_ROLES, MAX_ATTACHMENT_BYTES, NOT_STORED } from './common.ts';

/** Emergencias y verificación de noticias. */

const ALLOWED_DOC_MIMES = new Set(['application/pdf', 'text/plain']);

const ALLOWED_IMG_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function parseVerifiedAttachment(rawDataUrl: unknown): {
  valid: boolean;
  error?: string;
  mime?: string;
  base64?: string;
  sizeBytes?: number;
  isImage?: boolean;
} {
  if (typeof rawDataUrl !== 'string' || !rawDataUrl.trim()) {
    return { valid: true };
  }
  const match = rawDataUrl.trim().match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { valid: false, error: 'Archivo adjunto inválido. Usa imagen (JPG/PNG/WebP) o documento (PDF/TXT).' };
  }
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  const isImage = ALLOWED_IMG_MIMES.has(mime);
  const isDoc = ALLOWED_DOC_MIMES.has(mime);
  if (!isImage && !isDoc) {
    return { valid: false, error: 'Formato no permitido. Solo se aceptan JPG, PNG, WebP, PDF o TXT.' };
  }
  const sizeBytes = Math.floor((base64.length * 3) / 4);
  if (sizeBytes > MAX_ATTACHMENT_BYTES) {
    return { valid: false, error: 'El archivo supera el límite permitido de 3 MB.' };
  }
  if (!isImage) return { valid: true, mime, base64, sizeBytes, isImage };
  const clean = withoutMetadata(Buffer.from(base64, 'base64'), mime);
  if (!clean) return { valid: false, error: 'La imagen está dañada o no es del tipo que indica. Prueba con otra.' };
  return { valid: true, mime, base64: clean.toString('base64'), sizeBytes: clean.length, isImage };
}

/** El análisis vuelve desde el navegador: solo se guardan sus campos conocidos, y cortos. */
function readAiAnalysis(raw: unknown): FactCheckAiAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const list = (value: unknown) =>
    Array.isArray(value) ? value.slice(0, 12).map((v) => asText(v).trim().slice(0, 400)).filter(Boolean) : [];
  return {
    risk_signal: data.risk_signal === 'bajo' || data.risk_signal === 'alto' ? data.risk_signal : 'medio',
    observed_cues: list(data.observed_cues),
    recommended_verdict: isValidVerdict(data.recommended_verdict) ? data.recommended_verdict : 'en_revision',
    verification_questions: list(data.verification_questions),
    summary: asText(data.summary).trim().slice(0, 1500),
    latency_ms: Math.max(0, asNumber(data.latency_ms) || 0),
  };
}

export function registerEditorialRoutes(app: Express): void {
  app.get('/api/v1/emergencies', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const province = typeof req.query.province === 'string' ? req.query.province : undefined;
    const onlyActive = req.query.only_active === 'true';

    const items = listEmergencies({
      status,
      category,
      province,
      includeUnvalidated: !onlyActive && isTeam(req),
    });

    res.json({
      count: items.length,
      active_count: getActiveValidatedEmergencies().length,
      emergencies: items,
    });
  });

  app.post('/api/v1/emergencies', async (req, res) => {
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const category = body.category;
    const alertLevel = body.alert_level;
    const provinces = Array.isArray(body.provinces)
      ? body.provinces.map((p: unknown) => asText(p).trim()).filter(Boolean).slice(0, 24)
      : [];
    const cantons = typeof body.cantons === 'string' ? body.cantons.trim().slice(0, 200) : '';
    const issuingOrg = typeof body.issuing_org === 'string' ? body.issuing_org.trim() : '';
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const eventDate = typeof body.event_date === 'string' && body.event_date.trim()
      ? body.event_date.trim().slice(0, 32)
      : new Date().toISOString().slice(0, 10);
    const sourceLabel = typeof body.source_label === 'string' && body.source_label.trim()
      ? body.source_label.trim().slice(0, 120)
      : issuingOrg || 'Fuente primaria';
    const sourceUrl = typeof body.source_url === 'string' ? body.source_url.trim() : '';
    const recommendedCategories = Array.isArray(body.recommended_categories)
      ? (body.recommended_categories as NeedCategory[]).slice(0, 13)
      : [];
    const actorRole = resolveActor(req).role;
    const validateNow = body.validate_now === true;

    if (title.length < 5 || title.length > 160) {
      res.status(422).json({ error: 'Ingresa un título claro de la emergencia (5 a 160 caracteres).' });
      return;
    }
    if (!isValidEmergencyType(category)) {
      res.status(422).json({ error: 'Selecciona un tipo de evento válido.' });
      return;
    }
    if (!isValidAlertLevel(alertLevel)) {
      res.status(422).json({ error: 'Selecciona un nivel de alerta válido.' });
      return;
    }
    if (provinces.length === 0) {
      res.status(422).json({ error: 'Indica al menos una provincia afectada.' });
      return;
    }
    if (issuingOrg.length < 3 || issuingOrg.length > 120) {
      res.status(422).json({ error: 'Indica la entidad o medio que emite la alerta o fuente.' });
      return;
    }
    if (summary.length < 15 || summary.length > 1200) {
      res.status(422).json({ error: 'Describe la situación actual verificable (mínimo 15 caracteres).' });
      return;
    }
    if (!sourceUrl) {
      res.status(422).json({ error: 'Toda emergencia debe incluir al menos un enlace HTTPS de fuente verificable.' });
      return;
    }
    const urlCheck = await validateSafeExternalUrlWithDns(sourceUrl);
    if (!urlCheck.valid) {
      res.status(422).json({ error: `Enlace de fuente rechazado: ${urlCheck.reason}` });
      return;
    }

    const canValidate = EDITORIAL_ROLES.has(actorRole);
    const sources: EmergencySourceRef[] = [
      { label: sourceLabel, url: sourceUrl, added_at: new Date().toISOString() },
    ];

    const created = createEmergency({
      title,
      category,
      alert_level: alertLevel,
      provinces,
      cantons,
      issuing_org: issuingOrg,
      summary,
      event_date: eventDate,
      sources,
      recommended_categories: recommendedCategories,
      submitted_by_role: actorRole,
      auto_validate_by_editor: canValidate && validateNow,
    });

    res.status(201).json({
      emergency: created,
      message: created.status === 'activa_verificada'
        ? `Emergencia ${created.code} registrada y validada con fuente.`
        : `Emergencia ${created.code} recibida en espera de validación editorial.`,
    });
  });

  app.patch('/api/v1/emergencies/:id/status', async (req, res) => {
    const actor = requireRole(
      req,
      res,
      EDITORIAL_ROLES,
      'Solo periodistas verificados (official_media) o super_admin pueden validar o cerrar emergencias.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const extraUrl = typeof req.body?.source_url === 'string' ? req.body.source_url.trim() : '';
    const extraLabel = typeof req.body?.source_label === 'string' ? req.body.source_label.trim() : '';

    if (!isValidEmergencyStatus(nextStatus)) {
      res.status(422).json({ error: 'Estado de emergencia inválido.' });
      return;
    }

    let extraSource: EmergencySourceRef | null = null;
    if (extraUrl) {
      const check = await validateSafeExternalUrlWithDns(extraUrl);
      if (!check.valid) {
        res.status(422).json({ error: `Fuente adicional inválida: ${check.reason}` });
        return;
      }
      extraSource = {
        label: extraLabel || 'Fuente de contraste',
        url: extraUrl,
        added_at: new Date().toISOString(),
      };
    }

    const existing = getEmergencyById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Emergencia no encontrada.' });
      return;
    }

    const updated = updateEmergencyStatus(req.params.id, nextStatus, actorRole, note, extraSource);
    res.json({ emergency: updated });
  });

  app.get('/api/v1/factcheck', (req, res) => {
    const verdict = typeof req.query.verdict === 'string' ? req.query.verdict : undefined;
    const mediaKind = typeof req.query.media_kind === 'string' ? req.query.media_kind : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const items = listFactChecks({ verdict, media_kind: mediaKind, q }).filter((f) => f.verdict !== 'en_revision' || isTeam(req));
    res.json({
      count: items.length,
      items,
    });
  });

  app.post('/api/v1/factcheck/analyze', async (req, res) => {
    try {
      const headline = typeof req.body?.headline === 'string' ? req.body.headline.trim() : '';
      const claimSummary = typeof req.body?.claim_summary === 'string' ? req.body.claim_summary.trim() : '';
      const sourceUrl = typeof req.body?.source_url === 'string' ? req.body.source_url.trim() : '';
      const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'desconocida';
      const attachment = parseVerifiedAttachment(req.body?.attachment_data_url);

      if (!attachment.valid) {
        res.status(422).json({ error: attachment.error });
        return;
      }
      if (headline.length < 4 && claimSummary.length < 10 && !sourceUrl && !attachment.base64) {
        res.status(422).json({ error: 'Aporta un texto, enlace o archivo para analizar.' });
        return;
      }
      if (sourceUrl) {
        const urlCheck = validateSafePublicHttpsUrl(sourceUrl);
        if (!urlCheck.valid) {
          res.status(422).json({ error: urlCheck.reason });
          return;
        }
      }

      const ai = getGeminiClient();
      const startedAt = Date.now();
      const promptText = [
        `Titular o afirmación a verificar: ${headline || 'Sin titular'}`,
        `Resumen / contexto aportado: ${claimSummary || 'Sin resumen adicional'}`,
        `Plataforma / origen: ${platform}`,
        `Enlace aportado: ${sourceUrl || 'Ninguno'}`,
        `Adjunto: ${attachment.mime ? `${attachment.mime} (${attachment.sizeBytes} bytes)` : 'Ninguno'}`,
        'Evalúa señales objetivas de posible desinformación, reciclaje de contenido antiguo, falta de fuente primaria, lenguaje alarmista o incoherencias. NO publiques ni afirmes con certeza absoluta sin contraste humano; entrega una recomendación técnica y preguntas concretas de verificación para el periodista.',
      ].join('\n');

      const inputParts: Array<{ type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }> = [];
      if (attachment.isImage && attachment.mime && attachment.base64) {
        inputParts.push({ type: 'image', mime_type: attachment.mime, data: attachment.base64 });
      }
      inputParts.push({ type: 'text', text: promptText });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres un asistente editorial de verificación de hechos (fact-checking) en Ecuador para periodistas que combaten desinformación en emergencias (videos, fotos, capturas, audios o noticias falsas). Responde estrictamente JSON válido en español neutro. Usa recommended_verdict solo entre: en_revision, verificado_real, parcialmente_cierto, fuera_de_contexto, falso_manipulado.',
        input: inputParts,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              risk_signal: { type: 'string', enum: ['bajo', 'medio', 'alto'] },
              observed_cues: { type: 'array', items: { type: 'string' } },
              recommended_verdict: {
                type: 'string',
                enum: [
                  'en_revision',
                  'verificado_real',
                  'parcialmente_cierto',
                  'fuera_de_contexto',
                  'falso_manipulado',
                ],
              },
              verification_questions: { type: 'array', items: { type: 'string' } },
              summary: { type: 'string' },
            },
            required: ['risk_signal', 'observed_cues', 'recommended_verdict', 'verification_questions', 'summary'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Omit<FactCheckAiAnalysis, 'latency_ms'>;
      res.json({
        analysis: {
          ...parsed,
          latency_ms: Date.now() - startedAt,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'El asistente de análisis necesita GEMINI_API_KEY configurada en el servidor. Puedes continuar la verificación manualmente.',
        });
        return;
      }
      res.status(502).json({
        error: 'No se pudo completar el análisis automático en este momento. Puedes publicar tu verificación manualmente.',
      });
    }
  });

  app.post('/api/v1/factcheck', async (req, res) => {
    const body = req.body ?? {};
    const headline = typeof body.headline === 'string' ? body.headline.trim() : '';
    const claimSummary = typeof body.claim_summary === 'string' ? body.claim_summary.trim() : '';
    const mediaKind = body.media_kind;
    const platform = typeof body.platform === 'string' && body.platform.trim()
      ? body.platform.trim().slice(0, 60)
      : 'web';
    const sourceUrl = typeof body.source_url === 'string' ? body.source_url.trim() : '';
    const fileName = typeof body.file_name === 'string' ? body.file_name.trim().slice(0, 140) : null;
    const province = typeof body.province === 'string' ? body.province.trim().slice(0, 80) : 'Nacional';
    const emergencyId = typeof body.emergency_id === 'string' && body.emergency_id.trim()
      ? body.emergency_id.trim()
      : null;
    const verdict = isValidVerdict(body.verdict) ? body.verdict : 'en_revision';
    const explanation = typeof body.explanation === 'string' ? body.explanation.trim().slice(0, 1200) : '';
    const refUrl = typeof body.reference_source_url === 'string' ? body.reference_source_url.trim() : '';
    const refLabel = typeof body.reference_source_label === 'string' && body.reference_source_label.trim()
      ? body.reference_source_label.trim().slice(0, 120)
      : 'Fuente de contraste';
    const submittedByName = typeof body.submitted_by_name === 'string' && body.submitted_by_name.trim()
      ? body.submitted_by_name.trim().slice(0, 120)
      : 'Redacción verificada';
    const actorRole = resolveActor(req).role;

    if (headline.length < 5 || headline.length > 180) {
      res.status(422).json({ error: 'Escribe un titular claro del contenido a verificar (5 a 180 caracteres).' });
      return;
    }
    if (!isValidMediaKind(mediaKind)) {
      res.status(422).json({ error: 'Selecciona el tipo de contenido (enlace, imagen, documento o texto).' });
      return;
    }
    if (claimSummary.length < 10 || claimSummary.length > 1500) {
      res.status(422).json({ error: 'Describe brevemente qué afirma el enlace, foto o documento (mínimo 10 caracteres).' });
      return;
    }

    const attachment = parseVerifiedAttachment(body.attachment_data_url);
    if (!attachment.valid) {
      res.status(422).json({ error: attachment.error });
      return;
    }

    if (mediaKind === 'url' && !sourceUrl) {
      res.status(422).json({ error: 'Ingresa el enlace HTTPS de la publicación o noticia a verificar.' });
      return;
    }
    if (sourceUrl) {
      const check = validateSafePublicHttpsUrl(sourceUrl);
      if (!check.valid) {
        res.status(422).json({ error: `Enlace evaluado no válido: ${check.reason}` });
        return;
      }
    }

    const referenceSources: EmergencySourceRef[] = [];
    if (refUrl) {
      const refCheck = await validateSafeExternalUrlWithDns(refUrl);
      if (!refCheck.valid) {
        res.status(422).json({ error: `Fuente de contraste inválida: ${refCheck.reason}` });
        return;
      }
      referenceSources.push({ label: refLabel, url: refUrl, added_at: new Date().toISOString() });
    }

    const contentSha256 = computeContentSha256({
      fileBufferBase64: attachment.base64 || null,
      sourceUrl,
      claimSummary,
    });

    const canPublish = EDITORIAL_ROLES.has(actorRole);
    const aiAnalysis: FactCheckAiAnalysis | null =
      readAiAnalysis(body.ai_analysis);

    const created = createFactCheck({
      headline,
      claim_summary: claimSummary,
      media_kind: mediaKind,
      platform,
      source_url: sourceUrl,
      file_name: attachment.base64 ? (fileName || `evidencia.${attachment.mime?.split('/')[1] || 'bin'}`) : null,
      file_mime: attachment.mime || null,
      file_size_bytes: attachment.sizeBytes || null,
      content_sha256: contentSha256,
      image_preview_data_url: attachment.isImage ? `data:${attachment.mime};base64,${attachment.base64}` : null,
      province,
      emergency_id: emergencyId,
      verdict,
      explanation: explanation || (canPublish ? '' : 'Pendiente de revisión por periodista verificado.'),
      reference_sources: referenceSources,
      ai_analysis: aiAnalysis,
      submitted_by_name: submittedByName,
      can_publish_directly: canPublish,
      actor_role: actorRole,
    });
    if (typeof created === 'string') {
      res.status(503).json({ error: NOT_STORED[created] });
      return;
    }

    res.status(201).json({
      item: created,
      message: created.duplicate_of_folio
        ? `Atención: esta huella digital SHA-256 coincide con el reporte previo ${created.duplicate_of_folio}.`
        : created.published_at
          ? `Verificación ${created.folio} publicada (${FACT_CHECK_VERDICT_LABELS[created.verdict]}).`
          : `Reporte ${created.folio} enviado a revisión de periodistas verificados.`,
    });
  });

  app.patch('/api/v1/factcheck/:id/review', async (req, res) => {
    const actor = requireRole(
      req,
      res,
      EDITORIAL_ROLES,
      'Solo periodistas verificados (official_media) o super_admin pueden emitir o modificar veredictos públicos.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const verdict = req.body?.verdict;
    const explanation = typeof req.body?.explanation === 'string' ? req.body.explanation.trim() : '';
    const refUrl = typeof req.body?.reference_source_url === 'string' ? req.body.reference_source_url.trim() : '';
    const refLabel = typeof req.body?.reference_source_label === 'string' && req.body.reference_source_label.trim()
      ? req.body.reference_source_label.trim().slice(0, 120)
      : 'Fuente de contraste';

    if (!isValidVerdict(verdict)) {
      res.status(422).json({ error: 'Veredicto inválido.' });
      return;
    }
    if (explanation.length < 10) {
      res.status(422).json({ error: 'Explica brevemente el fundamento de la verificación (mínimo 10 caracteres).' });
      return;
    }

    let refSource: EmergencySourceRef | null = null;
    if (refUrl) {
      const check = await validateSafeExternalUrlWithDns(refUrl);
      if (!check.valid) {
        res.status(422).json({ error: `Fuente de contraste inválida: ${check.reason}` });
        return;
      }
      refSource = { label: refLabel, url: refUrl, added_at: new Date().toISOString() };
    }

    const existing = getFactCheckById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Verificación no encontrada.' });
      return;
    }

    const updated = reviewFactCheck(req.params.id, {
      verdict,
      explanation,
      reference_source: refSource,
      actor_role: actorRole,
    });

    res.json({ item: updated });
  });
}
