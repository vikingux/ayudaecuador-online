import { type Express, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { requireRole, resolveActor } from '../auth/actor.ts';
import { LOPDP_CONSENT_VERSION } from '../consent.ts';
import { getGeminiClient } from '../geminiClient.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { availablePet, petAiEnabled, petSignals, reviewedPetImage, signalList } from '../reunificationPetAi.ts';
import {
  addAudit,
  createClaimRequest,
  createReunificationRecord,
  findClaimCase,
  getInternalRecordById,
  getReviewSummary,
  getSummary as getReunificationSummary,
  hasSupervisedClaim,
  isCurrentCase,
  listAuditLogs as listReunificationAuditLogs,
  listMatches as listReunificationMatches,
  listOppositeActiveCandidates,
  listPublicCases as listReunificationCases,
  listPublicClaims,
  listVisitorCases,
  mayReadCase,
  moderateRecord as moderateReunificationRecord,
  reviewClaimRequest,
  reviewMatchCandidate,
  upsertAiMatchCandidate,
  validateSafeImageDataUrl,
} from '../reunificationStore.ts';
import { NOT_STORED } from './common.ts';

/** Fase 2: búsqueda de personas y mascotas. */

const LOPDP_HMAC_KEY =
  process.env.LOPDP_HMAC_KEY?.trim() || crypto.randomBytes(32).toString('hex');

// ---------------------------------------------------------------------------
// 7. Phase 2 Isolated Module: Reunification of Missing/Found Persons & Pets
//    Strictly isolated from Phase 1 centers/needs tables and public open feeds
// ---------------------------------------------------------------------------
const PHASE2_MODERATOR_ROLES = new Set(['super_admin', 'official_media']);

const PHASE2_DECISIONS = new Set(['approve', 'reject', 'mark_reunited', 'archive']);

function reunificationReviewer(req: Request, res: Response) {
  return requireRole(req, res, PHASE2_MODERATOR_ROLES, 'Se requiere una credencial de revisión de reunificación.')?.role;
}

function requirePetAnalysis(req: Request, res: Response, next: NextFunction) {
  res.set('Cache-Control', 'private, no-store');
  if (!petAiEnabled()) {
    res.status(503).json({ error: 'Análisis de mascotas desactivado. Requiere PHASE2_AI_ENABLED y GEMINI_API_KEY.' });
    return;
  }
  if (!reunificationReviewer(req, res)) return;
  if (req.body?.subject_kind !== 'pet' || req.body.external_analysis_approved !== true) {
    res.status(422).json({ error: 'Solo se admite el envío autorizado de rasgos de mascotas.' });
    return;
  }
  next();
}

export function registerReunificationRoutes(app: Express): void {
  app.get('/api/v2/reunification/cases', (req, res) => {
    // Una sesión abierta no basta para incluir a menores. El equipo debe abrir la revisión.
    const reviewing = req.query.review === '1';
    const session = reviewing
      ? requireRole(req, res, PHASE2_MODERATOR_ROLES, 'Se requiere una credencial de revisión de reunificación.')
      : resolveActor(req);
    if (!session) return;
    // Los clientes editoriales con credencial propia conservan su vista de adultos y mascotas.
    const editorial = req.query.review === undefined && session.source === 'bearer' && session.role === 'official_media';
    const role = reviewing || editorial ? session.role : 'public';
    if (role !== 'public') {
      addAudit(null, role, 'private_cases_read', 'Consulta de la bandeja privada de reunificación.');
    }
    const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
    const direction = typeof req.query.direction === 'string' ? req.query.direction : undefined;
    const province = typeof req.query.province === 'string' ? req.query.province : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;

    res.json({
      lopdp_policy: LOPDP_CONSENT_VERSION,
      ai_enabled: petAiEnabled() && PHASE2_MODERATOR_ROLES.has(resolveActor(req).role),
      summary: getReunificationSummary(),
      review_summary: role === 'public' ? undefined : getReviewSummary(role),
      cases: role === 'public'
        ? listVisitorCases({ kind, direction, province, status, q })
        : listReunificationCases({ kind, direction, province, status, q }, role),
      matches: listReunificationMatches(role),
      claims: listPublicClaims(role),
      audit_logs: listReunificationAuditLogs(role),
    });
  });

  app.post('/api/v2/reunification/cases', (req, res) => {
    const body = req.body ?? {};
    const subjectKind = body.subject_kind === 'person' || body.subject_kind === 'pet' ? body.subject_kind : null;
    const direction = body.direction === 'missing' || body.direction === 'found' ? body.direction : null;
    const isMinor = subjectKind === 'person' && body.is_minor === true;
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    const approximateAge = typeof body.approximate_age === 'string' ? body.approximate_age.trim() : '';
    const speciesOrProfile = typeof body.species_or_profile === 'string' ? body.species_or_profile.trim() : '';
    const physicalDescription = typeof body.physical_description === 'string' ? body.physical_description.trim() : '';
    const distinctiveMarks = typeof body.distinctive_marks === 'string' ? body.distinctive_marks.trim() : '';
    const clothingOrCollar = typeof body.clothing_or_collar === 'string' ? body.clothing_or_collar.trim() : '';
    const privateVerificationDetail =
      typeof body.private_verification_detail === 'string'
        ? body.private_verification_detail.trim().slice(0, 500)
        : '';
    const province = typeof body.province === 'string' ? body.province.trim() : '';
    const canton = typeof body.canton === 'string' ? body.canton.trim() : '';
    const lastSeenZone = typeof body.last_seen_zone === 'string' ? body.last_seen_zone.trim() : '';
    const lastSeenAt = typeof body.last_seen_at === 'string' ? body.last_seen_at.trim() : new Date().toISOString();
    const reporterName = typeof body.reporter_name === 'string' ? body.reporter_name.trim() : '';
    const reporterContact = typeof body.reporter_contact === 'string' ? body.reporter_contact.trim() : '';
    const consentAccepted = body.lopdp_consent_accepted === true;
    const guardianAuthorization = body.guardian_authorization === true;

    if (!subjectKind || !direction) {
      res.status(422).json({ error: 'Selecciona si corresponde a persona o mascota, y si está extraviada o encontrada.' });
      return;
    }
    if (subjectKind === 'person' && typeof body.is_minor !== 'boolean') {
      res.status(422).json({ error: 'Indica si la persona es menor de edad para proteger su expediente.' });
      return;
    }
    if (!consentAccepted) {
      res.status(422).json({ error: 'Debes aceptar el consentimiento informado LOPDP Ecuador para registrar el caso.' });
      return;
    }
    if (isMinor && body.photo_data_url) {
      res.status(422).json({ error: 'Para proteger a menores, registra el reporte sin fotografía.' });
      return;
    }
    if (isMinor && !guardianAuthorization) {
      res.status(422).json({
        error: 'Para registrar un menor de edad se exige autorización expresa del representante legal o autoridad competente (Art. 21 LOPDP).',
      });
      return;
    }
    if (fullName.length < 2 || fullName.length > 120) {
      res.status(422).json({ error: 'Ingresa el nombre o alias identificativo (2 a 120 caracteres).' });
      return;
    }
    if (physicalDescription.length < 10 || physicalDescription.length > 1000) {
      res.status(422).json({ error: 'Describe rasgos físicos con al menos 10 caracteres.' });
      return;
    }
    if (!province || !canton || !lastSeenZone) {
      res.status(422).json({ error: 'Provincia, cantón y zona aproximada son obligatorios.' });
      return;
    }
    if (reporterName.length < 3 || reporterContact.length < 6) {
      res.status(422).json({ error: 'Ingresa nombre y medio de contacto privado del reportante (se almacenan cifrados).' });
      return;
    }

    let safePhotoDataUrl: string | null = null;
    let safePhotoMime: string | null = null;
    let safePhotoBase64: string | null = null;

    if (typeof body.photo_data_url === 'string' && body.photo_data_url.trim()) {
      const check = validateSafeImageDataUrl(body.photo_data_url.trim());
      if (!check.valid) {
        res.status(422).json({ error: check.reason || 'Imagen adjunta inválida.' });
        return;
      }
      safePhotoDataUrl = `data:${check.mime_type};base64,${check.base64}`;
      safePhotoMime = check.mime_type || null;
      safePhotoBase64 = check.base64 || null;
    }

    const ipHmac = crypto
      .createHmac('sha256', LOPDP_HMAC_KEY)
      .update(req.ip || 'unknown')
      .digest('hex');

    const created = createReunificationRecord({
      subject_kind: subjectKind,
      direction,
      is_minor: isMinor,
      full_name: fullName,
      approximate_age: approximateAge || 'Por confirmar',
      species_or_profile: speciesOrProfile || (subjectKind === 'person' ? 'Persona' : 'Mascota'),
      physical_description: physicalDescription,
      distinctive_marks: distinctiveMarks,
      clothing_or_collar: clothingOrCollar,
      province,
      canton,
      last_seen_zone: lastSeenZone,
      last_seen_at: lastSeenAt,
      reporter_name: reporterName,
      reporter_contact: reporterContact,
      reporter_ip_hmac: ipHmac,
      private_verification_detail: privateVerificationDetail || undefined,
      photo_data_url: safePhotoDataUrl,
      photo_mime_type: safePhotoMime,
      photo_base64: safePhotoBase64,
      photo_public_mode:
        body.photo_public_mode === 'visible' || body.photo_public_mode === 'hidden_minor'
          ? body.photo_public_mode
          : 'blurred_pending',
      guardian_authorization: guardianAuthorization,
    });
    if (typeof created === 'string') {
      res.status(503).json({ error: NOT_STORED[created] });
      return;
    }

    res.status(201).json({
      case: { id: created.id, case_code: created.case_code, status: created.status },
      summary: getReunificationSummary(),
      message: 'Reporte recibido para revisión humana. Tu contacto y detalle de verificación se guardan cifrados y nunca se publican.',
    });
  });

  app.get('/api/v2/reunification/matches', (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const role = reunificationReviewer(req, res);
    if (role) res.json({ enabled: petAiEnabled(), matches: listReunificationMatches(role) });
  });

  app.post('/api/v2/reunification/analyze-photo', requirePetAnalysis, async (req, res) => {
    try {
      const image = reviewedPetImage(req.body.photo_data_url);
      if (!image) {
        res.status(422).json({ error: 'Usa una foto de mascota sin metadatos, recodificada por el formulario.' });
        return;
      }
      const ai = getGeminiClient();
      const startedAt = Date.now();
      const guidance = 'Describe solo características de la mascota, como tipo, tamaño, pelaje y collar. No transcribas placas, documentos, ubicaciones ni datos personales. Si hay personas o no hay una mascota, devuelve los campos vacíos.';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: `${guidance} Responde únicamente JSON válido en español neutro.`,
        input: [
          image,
          {
            type: 'text',
            text: 'Extrae los rasgos visibles para llenar la ficha de búsqueda y recuerda al usuario reservar un detalle secreto para verificación de entrega.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggested_profile: { type: 'string' },
              approximate_age: { type: 'string' },
              physical_description: { type: 'string' },
              clothing_or_collar: { type: 'string' },
              distinctive_marks: { type: 'string' },
              verification_tip: { type: 'string' },
            },
            required: [
              'suggested_profile',
              'approximate_age',
              'physical_description',
              'clothing_or_collar',
              'distinctive_marks',
              'verification_tip',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({
        latency_ms: Date.now() - startedAt,
        traits: parsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'La función de análisis automático de fotos necesita GEMINI_API_KEY configurada en el servidor. Mientras tanto, puedes completar los rasgos manualmente.',
        });
        return;
      }
      res.status(502).json({
        error: 'No se pudo analizar la fotografía en este momento. Puedes escribir la descripción manualmente.',
      });
    }
  });

  app.post('/api/v2/reunification/cases/:id/claims', createRateLimiter('phase2_claims', 10, 60_000), (req, res) => {
    const caseRecord = getInternalRecordById(req.params.id);
    if (!caseRecord || !isCurrentCase(caseRecord) || !mayReadCase(caseRecord, resolveActor(req).role)) {
      res.status(404).json({ error: 'Caso no encontrado.' });
      return;
    }

    const body = req.body ?? {};
    const relationshipType = typeof body.relationship_type === 'string' ? body.relationship_type.trim() : '';
    const claimantName = typeof body.claimant_name === 'string' ? body.claimant_name.trim() : '';
    const claimantContact = typeof body.claimant_contact === 'string' ? body.claimant_contact.trim() : '';
    const proofDescription = typeof body.proof_description === 'string' ? body.proof_description.trim() : '';
    const inPersonIdAgreed = body.in_person_id_agreed === true;
    const consentAccepted = body.lopdp_consent_accepted === true;

    if (!consentAccepted || !inPersonIdAgreed) {
      res.status(422).json({
        error: 'Debes aceptar la verificación presencial con documento de identidad y la política de privacidad.',
      });
      return;
    }
    if (relationshipType.length < 3 || claimantName.length < 3 || claimantContact.length < 6) {
      res.status(422).json({
        error: 'Completa el parentesco o vínculo, tu nombre y un medio de contacto privado.',
      });
      return;
    }
    if (proofDescription.length < 10 || proofDescription.length > 600) {
      res.status(422).json({
        error: 'Describe una prueba o detalle privado que solo el familiar o dueño real conozca (mínimo 10 caracteres).',
      });
      return;
    }

    const ipHmac = crypto
      .createHmac('sha256', LOPDP_HMAC_KEY)
      .update(req.ip || 'unknown')
      .digest('hex');

    const created = createClaimRequest({
      caseRecord,
      relationship_type: relationshipType,
      claimant_name: claimantName,
      claimant_contact: claimantContact,
      proof_description: proofDescription,
      claimant_ip_hmac: ipHmac,
      in_person_id_agreed: inPersonIdAgreed,
    });
    if (typeof created === 'string') {
      res.status(503).json({ error: NOT_STORED[created] });
      return;
    }

    res.status(201).json({
      claim: created,
      summary: getReunificationSummary(),
      message: caseRecord.is_minor
        ? `Solicitud ${created.claim_code} recibida. Al tratarse de un menor, la entrega únicamente se coordina con verificación presencial junto a DINAPEN / autoridad competente.`
        : `Solicitud ${created.claim_code} recibida. Un revisor humano contrastará tu detalle privado antes de autorizar cualquier contacto.`,
    });
  });

  app.post('/api/v2/reunification/claims/:id/review', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PHASE2_MODERATOR_ROLES,
      'Solo un revisor autorizado (super_admin u official_media) puede decidir sobre reclamos de entrega.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const decision = typeof req.body?.decision === 'string' ? req.body.decision.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    if (
      decision !== 'authorize_supervised' &&
      decision !== 'more_proof_needed' &&
      decision !== 'reject'
    ) {
      res.status(422).json({ error: 'Decisión inválida.' });
      return;
    }

    const target = findClaimCase(req.params.id);
    if (!target || !isCurrentCase(target) || !mayReadCase(target, actorRole)) {
      res.status(404).json({ error: 'Solicitud de verificación no encontrada.' });
      return;
    }
    if (target.is_minor && decision === 'authorize_supervised' &&
        !(req.body.identity_verified === true && req.body.relationship_verified === true && req.body.authority_present === true)) {
      res.status(422).json({ error: 'Confirma en persona la identidad y el vínculo en presencia de la autoridad competente.' });
      return;
    }

    const updated = reviewClaimRequest(
      req.params.id,
      decision,
      actorRole,
      note
    );
    if (!updated) {
      res.status(404).json({ error: 'Solicitud de verificación no encontrada.' });
      return;
    }

    res.json({
      claim: updated,
      summary: getReviewSummary(actorRole),
    });
  });

  app.post('/api/v2/reunification/cases/:id/moderate', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PHASE2_MODERATOR_ROLES,
      'Compuerta humana denegada: solo los roles super_admin u official_media pueden moderar casos de Fase 2.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const decision = typeof req.body?.decision === 'string' ? req.body.decision.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    if (!PHASE2_DECISIONS.has(decision)) {
      res.status(422).json({ error: 'Decisión de moderación no válida.' });
      return;
    }

    const record = getInternalRecordById(req.params.id);
    if (!record || !mayReadCase(record, actorRole)) {
      res.status(404).json({ error: 'Caso no encontrado en Fase 2.' });
      return;
    }
    if (record.is_minor && decision === 'mark_reunited' && !hasSupervisedClaim(record.id)) {
      res.status(409).json({ error: 'Primero se requiere un encuentro supervisado con identidad y vínculo verificados.' });
      return;
    }

    const updated = moderateReunificationRecord(
      req.params.id,
      decision as 'approve' | 'reject' | 'mark_reunited' | 'archive',
      actorRole,
      note
    );
    if (!updated) {
      res.status(404).json({ error: 'Caso no encontrado en Fase 2.' });
      return;
    }

    res.json({
      case: updated.is_minor ? { id: updated.id, case_code: updated.case_code, status: updated.status } : updated,
      summary: getReviewSummary(actorRole),
    });
  });

  app.use('/api/v2/reunification/matches', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  app.post('/api/v2/reunification/matches/:id/review', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PHASE2_MODERATOR_ROLES,
      'Solo un revisor humano autorizado (super_admin u official_media) puede confirmar o descartar coincidencias.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const decision = typeof req.body?.decision === 'string' ? req.body.decision.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    if (decision !== 'confirm_reunion' && decision !== 'dismiss') {
      res.status(422).json({ error: 'Decisión inválida. Usa confirm_reunion o dismiss.' });
      return;
    }

    if (!listReunificationMatches(actorRole).some(match => match.id === req.params.id)) {
      res.status(404).json({ error: 'Coincidencia candidata no encontrada.' });
      return;
    }
    const updated = reviewMatchCandidate(req.params.id, decision, actorRole, note);
    if (!updated) {
      res.status(404).json({ error: 'Coincidencia candidata no encontrada.' });
      return;
    }

    res.json({
      match: updated,
      summary: getReviewSummary(actorRole),
    });
  });

  app.post('/api/v2/reunification/ai-match', requirePetAnalysis, async (req, res) => {
    try {
      const sourceCaseId = typeof req.body?.source_case_id === 'string' ? req.body.source_case_id.trim() : '';
      const sourceRecord = getInternalRecordById(sourceCaseId);

      if (!sourceRecord || sourceRecord.is_minor || !isCurrentCase(sourceRecord)) {
        res.status(404).json({ error: 'Selecciona un caso válido de Fase 2 para buscar coincidencias.' });
        return;
      }

      if (!availablePet(sourceRecord)) {
        res.status(404).json({ error: 'Selecciona un caso válido de Fase 2 para buscar coincidencias.' });
        return;
      }
      const queryImageBlock = req.body.query_photo_data_url == null
        ? null : reviewedPetImage(req.body.query_photo_data_url);
      if (req.body.query_photo_data_url != null && !queryImageBlock) {
        res.status(422).json({ error: 'Usa una foto de mascota sin metadatos, recodificada por el formulario.' });
        return;
      }
      const signals = petSignals(sourceRecord);
      if (!queryImageBlock && signals.length === 0) {
        res.status(422).json({ error: 'No hay rasgos comparables. Revisa la ficha manualmente.' });
        return;
      }
      const candidates = listOppositeActiveCandidates('pet', sourceRecord.direction, sourceRecord.id)
        .filter(c => availablePet(c) && petSignals(c).length > 0).slice(0, 12);

      if (candidates.length === 0) {
        res.json({
          model: 'gemini-helium',
          latency_ms: 0,
          source_case_code: sourceRecord.case_code,
          candidates_evaluated: 0,
          matches: [],
          note: 'No hay casos activos en sentido opuesto (extraviado ↔ encontrado) para comparar en este momento.',
        });
        return;
      }

      // Las referencias solo tienen sentido dentro de esta consulta.
      const allowedIds = new Map(candidates.map((c, index) => [`m${index}`, c]));
      const ai = getGeminiClient();
      const startedAt = Date.now();
      const textPrompt = JSON.stringify({
        caso_origen: { rasgos: signals },
        candidatos_activos_opuestos: Array.from(allowedIds, ([case_id, c]) => ({ case_id, rasgos: petSignals(c) })),
      });

      const inputPayload = queryImageBlock
        ? [queryImageBlock, { type: 'text' as const, text: textPrompt }]
        : textPrompt;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Compara solo las mascotas del catálogo por rasgos. No transcribas placas ni datos personales. No proceses imágenes con personas. Sugiere coincidencias para revisión humana usando solo las referencias recibidas. No confirmes identidad. Responde en JSON en español.',
        input: inputPayload,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              analysis_summary: { type: 'string' },
              candidates: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    case_id: { type: 'string' },
                    affinity_band: { type: 'string', enum: ['alta', 'media', 'baja'] },
                    matching_signals: { type: 'array', items: { type: 'string' } },
                    divergences: { type: 'array', items: { type: 'string' } },
                    verification_checklist: { type: 'array', items: { type: 'string' } },
                    rationale: { type: 'string' },
                  },
                  required: [
                    'case_id',
                    'affinity_band',
                    'matching_signals',
                    'divergences',
                    'verification_checklist',
                    'rationale',
                  ],
                },
              },
            },
            required: ['analysis_summary', 'candidates'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        analysis_summary?: string;
        candidates?: Array<{
          case_id: string;
          affinity_band: 'alta' | 'media' | 'baja';
          matching_signals: string[];
          divergences: string[];
          verification_checklist: string[];
          rationale: string;
        }>;
      };

      if (!availablePet(sourceRecord) || getInternalRecordById(sourceRecord.id) !== sourceRecord) {
        res.status(409).json({ error: 'El caso ya no está disponible para comparar.' });
        return;
      }
      const savedMatches = [];
      for (const item of Array.isArray(parsed.candidates) ? parsed.candidates : []) {
        const candidateRec = allowedIds.get(item?.case_id);
        if (!candidateRec || !availablePet(candidateRec) || getInternalRecordById(candidateRec.id) !== candidateRec
          || !['alta', 'media', 'baja'].includes(item.affinity_band)) continue;
        allowedIds.delete(item.case_id);
        savedMatches.push(
          upsertAiMatchCandidate({
            source: sourceRecord,
            candidate: candidateRec,
            affinity_band: item.affinity_band,
            matching_signals: signalList(item.matching_signals),
            divergences: signalList(item.divergences),
            verification_checklist: signalList(item.verification_checklist),
            ai_rationale: typeof item.rationale === 'string' ? item.rationale.slice(0, 600) : '',
          })
        );
      }

      addAudit(
        null,
        'ai_copilot',
        'multimodal_match_scan',
        `Análisis IA (${queryImageBlock ? 'imagen+texto' : 'texto'}) evaluó ${candidates.length} candidatos opuestos.`
      );

      res.json({
        model: 'gemini-helium',
        used_image_input: Boolean(queryImageBlock),
        latency_ms: Date.now() - startedAt,
        source_case_code: sourceRecord.case_code,
        candidates_evaluated: candidates.length,
        analysis_summary: typeof parsed.analysis_summary === 'string' ? parsed.analysis_summary.slice(0, 600) : '',
        matches: savedMatches,
        summary: getReunificationSummary(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'GEMINI_API_KEY no está configurada en Settings > Secrets para ejecutar el emparejamiento IA.',
        });
        return;
      }
      res.status(502).json({
        error: 'No se pudo completar el análisis IA de coincidencias en este momento. Intenta nuevamente.',
      });
    }
  });
}
