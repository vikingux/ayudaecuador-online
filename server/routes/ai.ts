import { type Express } from 'express';
import {
  checkAiBudget,
  classifyAiPriority,
  getAiBudgetSnapshot,
  getCachedAiResponse,
  recordAiCallUsed,
  recordRulesHandled,
  setCachedAiResponse,
  triageCitizenQueryByRules,
} from '../aiBudgetGate.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { validateEcuadorId } from '../ecuadorId.ts';
import { getGeminiClient, hideLongNumbers } from '../geminiClient.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';

/** Ayudas de inteligencia artificial. Nunca aprueban nada por su cuenta. */

export function registerAiRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 2. Live Gemini AI: Needs Extractor from Unstructured Field Notes
  // ---------------------------------------------------------------------------
  app.post('/api/ai/extract-needs', async (req, res) => {
    try {
      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
      if (rawText.length < 8 || rawText.length > 3000) {
        res.status(400).json({ error: 'Ingresa entre 8 y 3000 caracteres de reporte operativo para analizar.' });
        return;
      }

      const ai = getGeminiClient();
      const startedAt = Date.now();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres un coordinador logístico humanitario en Ecuador. Extrae necesidades operativas de un mensaje breve de campo (WhatsApp, radio o nota) para cargarlas al inventario del centro de acopio. Usa estrictamente las categorías: agua, alimentos, medicina, ropa, voluntarios, logistica, rescate, energia, albergue, saneamiento, salud_mental, conectividad, veterinaria. Usa estrictamente urgencias: critica, alta, media, cubierta. Si algo ya está cubierto o sobra, márcalo como cubierta. Responde solo JSON válido en español neutro.',
        input: `Mensaje de campo del centro de acopio:\n"""\n${hideLongNumbers(rawText)}\n"""`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              operational_summary: { type: 'string' },
              suggested_operational_status: {
                type: 'string',
                enum: ['activo', 'saturado', 'cerrado_temporal'],
              },
              needs: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    category: {
                      type: 'string',
                      enum: [
                        'agua',
                        'alimentos',
                        'medicina',
                        'ropa',
                        'voluntarios',
                        'logistica',
                        'rescate',
                        'energia',
                        'albergue',
                        'saneamiento',
                        'salud_mental',
                        'conectividad',
                        'veterinaria',
                      ],
                    },
                    item_name: { type: 'string' },
                    urgency: {
                      type: 'string',
                      enum: ['critica', 'alta', 'media', 'cubierta'],
                    },
                    quantity_needed: { type: 'string' },
                    stock_notes: { type: 'string' },
                  },
                  required: ['category', 'item_name', 'urgency', 'quantity_needed', 'stock_notes'],
                },
              },
            },
            required: ['operational_summary', 'suggested_operational_status', 'needs'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({
        model: 'gemini-helium',
        latency_ms: Date.now() - startedAt,
        result: parsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'GEMINI_API_KEY no está configurada en Settings > Secrets para ejecutar el analizador IA en vivo.',
        });
        return;
      }
      res.status(502).json({ error: 'Servicio de análisis temporalmente no disponible. Intenta nuevamente.' });
    }
  });

  app.post('/api/ai/triage-entity', async (req, res) => {
    try {
      const {
        name = '',
        entity_type = '',
        ruc_or_id = '',
        id_valid,
        province = '',
        canton = '',
        address_line = '',
        latitude = '',
        longitude = '',
        evidence_text = '',
      } = req.body ?? {};

      if (!String(name).trim() || (!String(ruc_or_id).trim() && typeof id_valid !== 'boolean')) {
        res.status(400).json({ error: 'Nombre de la entidad y RUC/Cédula son obligatorios para el triaje IA.' });
        return;
      }

      const ai = getGeminiClient();
      const startedAt = Date.now();
      // Google no recibe la cédula ni el RUC: se comprueban aquí y solo va el resultado
      const idCheck = typeof id_valid === 'boolean' ? { valid: id_valid, type: 'revisado al recibir la solicitud' } : validateEcuadorId(String(ruc_or_id));
      const prompt = [
        `Nombre entidad: ${String(name).slice(0, 180)}`,
        `Tipo: ${String(entity_type).slice(0, 50)}`,
        `RUC/Cédula: no se envía. Revisión hecha aquí: ${idCheck.valid ? 'número válido' : 'número no válido'} (${idCheck.type}).`,
        `Provincia / Cantón declarados: ${String(province).slice(0, 80)} / ${String(canton).slice(0, 80)}`,
        `Dirección: ${String(address_line).slice(0, 255)}`,
        `Coordenadas declaradas: lat=${Number(latitude).toFixed(4)}, lng=${Number(longitude).toFixed(4)}`,
        `Respaldo / notas del solicitante: ${String(evidence_text).slice(0, 1500)}`,
      ].map(hideLongNumbers).join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres un auditor de verificación de centros humanitarios en Ecuador (super_admin copilot). El número de RUC o cédula no se te entrega: usa el resultado de la revisión que recibes. Analiza la coherencia aproximada de coordenadas dentro del Ecuador respecto a la provincia indicada, y calidad de la evidencia. Nunca apruebes automáticamente: entrega una recomendación técnica para decisión humana.',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              risk_level: { type: 'string', enum: ['bajo', 'medio', 'alto'] },
              suggested_action: { type: 'string', enum: ['verify', 'request_info', 'reject'] },
              geo_coherence: { type: 'string' },
              id_format_assessment: { type: 'string' },
              checklist_flags: {
                type: 'array',
                items: { type: 'string' },
              },
              audit_note_draft: { type: 'string' },
            },
            required: [
              'risk_level',
              'suggested_action',
              'geo_coherence',
              'id_format_assessment',
              'checklist_flags',
              'audit_note_draft',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({
        model: 'gemini-helium',
        latency_ms: Date.now() - startedAt,
        result: parsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'GEMINI_API_KEY no está configurada en Settings > Secrets para ejecutar el copiloto de triaje.',
        });
        return;
      }
      res.status(502).json({ error: 'Servicio de análisis temporalmente no disponible. Intenta nuevamente.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Live Gemini AI: Citizen Report & RSS Link Classifier (for Official Media Layers)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/classify-report', async (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
      const sourceUrl = typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl.trim() : '';
      const provinceHint = typeof req.body?.province === 'string' ? req.body.province.trim() : '';

      if (title.length < 5 || summary.length < 10) {
        res.status(400).json({ error: 'Ingresa un título y resumen del reporte o enlace RSS.' });
        return;
      }

      const urlCheck = validateSafePublicHttpsUrl(sourceUrl);
      if (!urlCheck.valid) {
        res.status(400).json({ error: urlCheck.reason });
        return;
      }

      const ai = getGeminiClient();
      const startedAt = Date.now();
      const prompt = [
        `Título: ${title.slice(0, 200)}`,
        `Resumen: ${hideLongNumbers(summary.slice(0, 1800))}`,
        `Provincia declarada: ${provinceHint.slice(0, 80) || 'No especificada'}`,
        `Enlace / Feed RSS aportado: ${sourceUrl ? `${sourceUrl.slice(0, 300)} (dominio: ${urlCheck.host})` : 'Ninguno'}`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres un editor de triaje de reportes ciudadanos y fuentes RSS para ayudaecuador.online en Ecuador. Clasifica el reporte para enrutarlo a la capa correcta de official_media (nacional, provincial o cantonal) o descartarlo si parece ruido/desinformación. Evalúa si la URL aportada corresponde a un dominio institucional o medio reconocible o requiere verificación manual. Nunca publiques ni confirmes hechos sin verificación humana.',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              recommended_media_tier: { type: 'string', enum: ['nacional', 'provincial', 'cantonal'] },
              detected_province: { type: 'string' },
              topic_category: {
                type: 'string',
                enum: ['albergue_acopio', 'vialidad_acceso', 'emergencia_inundacion', 'boletin_oficial', 'descartar_ruido'],
              },
              urgency: { type: 'string', enum: ['critica', 'alta', 'media', 'informativa'] },
              rss_source_assessment: { type: 'string' },
              moderation_checklist: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: [
              'recommended_media_tier',
              'detected_province',
              'topic_category',
              'urgency',
              'rss_source_assessment',
              'moderation_checklist',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({
        model: 'gemini-helium',
        latency_ms: Date.now() - startedAt,
        url_guard: urlCheck,
        result: parsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'GEMINI_API_KEY no está configurada en Settings > Secrets para clasificar reportes.',
        });
        return;
      }
      res.status(502).json({ error: 'Servicio de análisis temporalmente no disponible. Intenta nuevamente.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4B. Rules + .lnd Cache First Citizen Matcher (AI Budget Gate -> gemini-helium)
  // ---------------------------------------------------------------------------
  app.get('/api/v1/ai/budget', (_req, res) => {
    res.json(getAiBudgetSnapshot());
  });

  app.post('/api/ai/citizen-match', async (req, res) => {
    const startedAt = Date.now();
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const rawCenters = Array.isArray(req.body?.centers) && req.body.centers.length
        ? req.body.centers
        : PUBLIC_ALL_CENTERS;
      const centers = rawCenters.slice(0, 85);

      if (query.length < 3 || query.length > 500) {
        res.status(400).json({ error: 'Describe qué deseas donar o qué cantón buscas (mínimo 3 caracteres).' });
        return;
      }

      const cacheKey = `match:${query.toLowerCase()}`;
      const cached = getCachedAiResponse<{ answer: string; recommended_slugs: string[]; practical_tip: string }>(cacheKey);
      if (cached) {
        res.json({
          model: 'cache-local-lnd',
          engine_mode: 'cache_hit',
          latency_ms: Date.now() - startedAt,
          result: cached,
          ai_budget: getAiBudgetSnapshot(),
        });
        return;
      }

      // Stage 1: Deterministic rules + public-first hierarchy (0 AI tokens!)
      const rulesMatch = triageCitizenQueryByRules(query, centers);
      const priority = classifyAiPriority(query);
      const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());

      if (rulesMatch.confident || priority === 'bajo' || !hasKey) {
        recordRulesHandled();
        const resultPayload = {
          answer: rulesMatch.answer,
          recommended_slugs: rulesMatch.recommended_slugs,
          practical_tip: rulesMatch.practical_tip,
        };
        setCachedAiResponse(cacheKey, resultPayload);
        res.json({
          model: 'reglas-locales-lnd (0 tokens IA)',
          engine_mode: 'rules_and_lnd',
          priority,
          latency_ms: Date.now() - startedAt,
          result: resultPayload,
          ai_budget: getAiBudgetSnapshot(),
        });
        return;
      }

      // Stage 2: Budget gate — reserve top 30% strictly for critical cases
      const budget = checkAiBudget(priority);
      if (!budget.allowed) {
        recordRulesHandled();
        res.json({
          model: 'reglas-locales-lnd (respaldo por cuota)',
          engine_mode: 'rules_fallback_budget',
          priority,
          budget_reason: budget.reason,
          latency_ms: Date.now() - startedAt,
          result: {
            answer: rulesMatch.answer,
            recommended_slugs: rulesMatch.recommended_slugs,
            practical_tip: rulesMatch.practical_tip,
          },
          ai_budget: getAiBudgetSnapshot(),
        });
        return;
      }

      // Stage 3: Escalate to Gemini only for ambiguous/critical requests
      const ai = getGeminiClient();
      recordAiCallUsed();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Eres el asistente cívico de ayudaecuador.online. Recomienda ÚNICAMENTE centros presentes en el catálogo JSON adjunto (todos previamente verificados, priorizando Nivel 1 Estado). Indica brevemente por qué coincide cada centro. Nunca inventes centros, direcciones ni teléfonos.',
        input: JSON.stringify({
          consulta_ciudadana: query,
          centros_verificados: centers.slice(0, 25).map((c: Record<string, unknown>) => ({
            slug: c.slug,
            name: c.name,
            sector: c.sector,
            province: c.province,
            canton: c.canton,
            accepted_types: c.accepted_types,
          })),
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              recommended_slugs: {
                type: 'array',
                items: { type: 'string' },
              },
              practical_tip: { type: 'string' },
            },
            required: ['answer', 'recommended_slugs', 'practical_tip'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      setCachedAiResponse(cacheKey, parsed);
      res.json({
        model: 'gemini-helium',
        engine_mode: 'gemini_critical',
        priority,
        latency_ms: Date.now() - startedAt,
        result: parsed,
        ai_budget: getAiBudgetSnapshot(),
      });
    } catch {
      // Graceful degradation to rules so citizen always gets an answer
      const fallbackQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const rulesFallback = triageCitizenQueryByRules(fallbackQuery, PUBLIC_ALL_CENTERS);
      recordRulesHandled();
      res.json({
        model: 'reglas-locales-lnd (degradación segura)',
        engine_mode: 'rules_fallback_error',
        latency_ms: Date.now() - startedAt,
        result: {
          answer: rulesFallback.answer,
          recommended_slugs: rulesFallback.recommended_slugs,
          practical_tip: rulesFallback.practical_tip,
        },
        ai_budget: getAiBudgetSnapshot(),
      });
    }
  });
}
