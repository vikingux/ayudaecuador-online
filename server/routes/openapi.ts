import { type Express } from 'express';
import { AGENTIC_WORKFLOWS, INTEGRATION_CONNECTORS, TACTICAL_ROLES } from '../../src/data/tacticalCatalog.ts';

/** Descripción de la API para otros programas y agentes. */

export function registerOpenApiRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 1. OpenAPI 3.1 Specification for External Entities & Official Media
  // ---------------------------------------------------------------------------
  app.get('/api/v1/openapi.json', (req, res) => {
    const baseUrl = `${req.protocol}://${req.get('host') || 'ayudaecuador.online'}`;
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'ayudaecuador.online — Partner, Official Media & Public API',
        version: '1.1.0',
        description:
          'API interoperable para entidades verificadas, medios oficiales por capas (nacional/provincial/cantonal) y herramientas externas (n8n, Google Sheets, QGIS/ArcGIS, Slack, WhatsApp Cloud, lectores RSS).',
      },
      servers: [{ url: baseUrl }],
      security: [{ BearerPartnerToken: [] }],
      components: {
        securitySchemes: {
          BearerPartnerToken: {
            type: 'http',
            scheme: 'bearer',
            description: 'Token opaco con prefijo aec_live_... validado por SHA-256 y scopes granulares.',
          },
        },
        schemas: {
          NeedItem: {
            type: 'object',
            required: ['category', 'item_name', 'urgency'],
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
              item_name: { type: 'string', maxLength: 120 },
              urgency: { type: 'string', enum: ['critica', 'alta', 'media', 'cubierta'] },
              quantity_needed: { type: 'string', maxLength: 80 },
              stock_notes: { type: 'string', maxLength: 160 },
            },
          },
        },
      },
      paths: {
        '/api/public/centers': {
          get: {
            summary: 'Listado público de centros verificados',
            security: [],
            parameters: [
              { name: 'province_id', in: 'query', schema: { type: 'integer' } },
              { name: 'canton_id', in: 'query', schema: { type: 'integer' } },
              { name: 'category', in: 'query', schema: { type: 'string' } },
              { name: 'urgency', in: 'query', schema: { type: 'string' } },
              { name: 'operational_status', in: 'query', schema: { type: 'string', enum: ['activo', 'saturado', 'cerrado_temporal'] } },
              { name: 'needs', in: 'query', description: 'Solo centros con pedidos abiertos', schema: { type: 'string', enum: ['abiertas'] } },
            ],
            responses: { '200': { description: 'Lista de centros verificados' } },
          },
        },
        '/api/public/inamhi': {
          get: {
            summary: 'Alertas vigentes del INAMHI con su zona, su severidad y su vencimiento',
            description: 'Sale del canal público del INAMHI (CAP 1.2), que se lee como mucho cada 10 minutos. `checked_at` es la última lectura completa; `null` si todavía no hubo.',
            security: [],
            responses: { '200': { description: 'Lista de avisos vigentes. Puede venir vacía.' } },
          },
        },
        '/api/public/history': {
          get: {
            summary: 'Qué ha pasado con las vías y las alertas, con lo que ya terminó',
            description: 'Lo más nuevo primero. `change` es `registro`, `reabierta` (ya hay paso) o `terminada` (la alerta se levantó). `source` es `null` si el cambio lo confirmó el equipo sin una nota. Lo no confirmado no sale.',
            security: [],
            responses: { '200': { description: 'Lista de hechos con su hora, su provincia y su fuente' } },
          },
        },
        '/api/public/rain-forecast': {
          get: {
            summary: 'Lluvia prevista para hoy y mañana en cada cantón. Es un pronóstico, no una alerta oficial',
            description: 'Datos de Open-Meteo (modelo ECMWF, CC BY 4.0), leídos como mucho cada 3 horas y clasificados con la tabla de lluvia diaria del INAMHI. `mm` son milímetros en el día. `parts` reparte el día en madrugada, mañana, tarde y noche, de 6 en 6 horas, o es `null` si no vino completo. `level` es `medio`, `alto`, `muy_alto` o `null`; `null` es por debajo de medio y no significa que no haya peligro. `days` viene vacío si no hay un dato vigente y completo. No se debe mostrar después de `valid_until`.',
            security: [],
            responses: { '200': { description: 'Hoy y mañana con sus cantones. Puede venir vacío.' } },
          },
        },
        '/api/public/centers/help': {
          get: {
            summary: 'Lugares donde la gente puede ir a recibir agua, comida, salud o techo',
            description: 'Solo lo que el centro o el equipo confirmó y sigue vigente (`expires_at`). Es distinto de `accepted_types`, que es lo que un centro recibe como donación.',
            security: [],
            responses: { '200': { description: 'Lista de lugares vigentes. Puede venir vacía.' } },
          },
        },
        '/api/v1/public/centers.geojson': {
          get: {
            summary: 'Feed GeoJSON RFC 7946 de centros verificados para QGIS / ArcGIS / Google My Maps',
            security: [],
            responses: { '200': { description: 'FeatureCollection GeoJSON' } },
          },
        },
        '/api/v1/public/centers.lnd': {
          get: {
            summary: 'Feed estructurado en formato LANDDY (.lnd) con hashes de bloque para ingesta en Paquidermus MCP',
            description: 'Compatible con vikingux/lnd-format y vikingux/paquidermus-index. Solo expone centros verificados sin PII privada.',
            security: [],
            responses: { '200': { description: 'Documento texto plano .lnd (text/plain; charset=utf-8)' } },
          },
        },
        '/api/public/citizen-reports': {
          post: {
            summary: 'Recepción ciudadana de reportes y enlaces RSS (requiere consentimiento LOPDP; entra en pending_review)',
            security: [],
            responses: { '201': { description: 'Reporte en cola de revisión para medio oficial o super_admin' } },
          },
        },
        '/api/public/lopdp/policy': {
          get: {
            summary: 'Aviso de privacidad y tratamiento bajo la Ley Orgánica de Protección de Datos Personales (LOPDP Ecuador)',
            security: [],
            responses: { '200': { description: 'Manifiesto de cumplimiento LOPDP y plazos ARCO+' } },
          },
        },
        '/api/public/lopdp/arco-requests': {
          post: {
            summary: 'Ejercicio de derechos ARCO+ (acceso, rectificación, actualización, eliminación, oposición, portabilidad, revocatoria)',
            security: [],
            responses: {
              '201': { description: 'Solicitud guardada con folio de seguimiento (plazo de 15 días)' },
              '503': { description: 'No se pudo guardar; no hay folio' },
            },
          },
        },
        '/api/admin/lopdp/arco-requests': {
          get: {
            summary: 'Solicitudes de derechos sobre datos personales (solo super_admin)',
            responses: { '200': { description: 'Solicitudes ordenadas por fecha límite' } },
          },
        },
        '/api/admin/lopdp/arco-requests/{folio}': {
          patch: {
            summary: 'Cambia el estado de una solicitud y anota qué se hizo (solo super_admin)',
            parameters: [{ name: 'folio', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'Solicitud actualizada' } },
          },
        },
        '/api/media/bulletins': {
          post: {
            summary: 'Publicación de boletines oficiales acotados por capa (nacional, provincial, cantonal)',
            responses: { '201': { description: 'Boletín oficial publicado' } },
          },
        },
        '/api/v1/center/needs/bulk': {
          post: {
            summary: 'Sincronización masiva de necesidades desde ERP, Excel o Google Sheets',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['mode', 'items'],
                    properties: {
                      mode: { type: 'string', enum: ['upsert', 'replace_category'] },
                      items: { type: 'array', items: { $ref: '#/components/schemas/NeedItem' } },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'Resumen de sincronización' } },
          },
        },
        '/api/v1/agent-playbook.json': {
          get: {
            summary: 'Playbook legible por máquina de roles RBAC, acciones, precondiciones y compuertas humanas para agentes IA / MCP',
            security: [],
            responses: { '200': { description: 'Contrato agéntico de roles y flujos tácticos' } },
          },
        },
        '/api/v1/webhooks': {
          post: {
            summary: 'Suscripción a webhooks firmados HMAC-SHA256',
            responses: { '201': { description: 'Webhook registrado' } },
          },
        },
        '/api/v2/reunification/cases': {
          get: {
            summary: 'Fase 2 aislada: listado público de personas/mascotas sin PII ni contactos privados',
            security: [],
            responses: { '200': { description: 'Lista de casos de reunificación y resumen' } },
          },
          post: {
            summary: 'Fase 2 aislada: registro de caso en pending_review con consentimiento LOPDP y cifrado AES-256-GCM',
            security: [],
            responses: { '201': { description: 'Caso recibido en cola de moderación humana' } },
          },
        },
        '/api/v2/reunification/ai-match': {
          post: {
            summary: 'Fase 2 aislada: emparejamiento multimodal Gemini (solo sugiere candidatos para revisión humana)',
            security: [],
            responses: { '200': { description: 'Candidatos sugeridos y lista de verificación humana' } },
          },
        },
        '/api/integrations/redir/center-qr/{slug}': {
          get: {
            summary: 'Fase 1: crea QR dinámico (POST /api/qr/add) y devuelve SVG imprimible (redir.page). Excluido de Fase 2.',
            security: [],
            responses: { '200': { description: 'Metadatos del QR dinámico, SVG escaneable y estado de conexión' } },
          },
        },
        '/api/integrations/paquidermus/status': {
          get: {
            summary: 'Fase 1: estado operativo y conteo de bloques del índice Paquidermus v0.5.1 (excluido de Fase 2)',
            security: [],
            responses: { '200': { description: 'Estado de salud, vectores y namespace ayudaecuador' } },
          },
        },
        '/api/integrations/paquidermus/sync': {
          post: {
            summary: 'Fase 1: empuja el feed .lnd de centros verificados hacia PUT /ingest/{ns}/centers.lnd',
            security: [],
            responses: { '200': { description: 'Resumen de ingesta .lnd (SHA-256 y bytes)' } },
          },
        },
        '/api/integrations/paquidermus/search': {
          post: {
            summary: 'Fase 1: consulta híbrida/contextual MCP JSON-RPC (search/context/recall) sobre centros verificados',
            security: [],
            responses: { '200': { description: 'Resultados con hashes de anclaje verificables' } },
          },
        },
        '/api/v1/donations/match': {
          post: {
            summary: 'Priorizador automático: ordena entidades verificadas según intención, tipo de aporte, urgencia y alerta oficial',
            security: [],
            responses: { '200': { description: 'Lista priorizada con puntaje y razones claras' } },
          },
        },
        '/api/v1/donations': {
          get: {
            summary: 'Listado público de lotes de donación registrados (sin exponer contactos privados)',
            security: [],
            responses: { '200': { description: 'Lotes y cadena de seguimiento' } },
          },
          post: {
            summary: 'Registra intención/compromiso de empresa, organización o ciudadano con folio único DON-EC-...',
            security: [],
            responses: { '201': { description: 'Lote registrado con folio y puntaje de prioridad' } },
          },
        },
        '/api/v1/donations/{folio}/status': {
          patch: {
            summary: 'Avanza el estado verificable del lote (comprometido -> en_transito -> recibido_en_destino -> verificado)',
            security: [],
            responses: { '200': { description: 'Lote actualizado con marca de tiempo' } },
          },
        },
        '/api/v1/donations/{folio}/qr': {
          get: {
            summary: 'Genera etiqueta QR SVG escaneable e imprimible para cajas/lotes (integrable con redir.page en Fase 1)',
            security: [],
            responses: { '200': { description: 'Metadatos del lote y SVG imprimible' } },
          },
        },
        '/api/v1/emergencies': {
          get: {
            summary: 'Registro dinámico de emergencias gestionadas y validadas con fuentes oficiales',
            security: [],
            responses: { '200': { description: 'Emergencias registradas (sin ejemplos estáticos obsoletos)' } },
          },
          post: {
            summary: 'Propone o registra una emergencia con fuente HTTPS verificable (solo editores validan como activa)',
            security: [],
            responses: { '201': { description: 'Emergencia registrada' } },
          },
        },
        '/api/v1/factcheck': {
          get: {
            summary: 'Verificaciones periodísticas contra desinformación (links RRSS, fotos, documentos) con hash SHA-256',
            security: [],
            responses: { '200': { description: 'Listado público de verificaciones y desmentidos' } },
          },
          post: {
            summary: 'Registra un enlace, foto o documento para verificar con detección de duplicados por SHA-256',
            security: [],
            responses: { '201': { description: 'Ficha de verificación creada' } },
          },
        },
        '/api/v1/intelligence/feeds': {
          get: {
            summary: 'Panel abierto: RSS oficial en vivo + emergencias validadas + verificaciones periodísticas publicadas',
            security: [],
            responses: { '200': { description: 'Entradas de monitoreo sin alertas obsoletas ni inventadas' } },
          },
        },
      },
    });
  });

  app.get('/api/v1/agent-playbook.json', (_req, res) => {
    res.json({
      platform: 'ayudaecuador.online',
      contribution_of: 'https://entusideas.com',
      license: 'LicenseRef-MITNC-1.0',
      license_url: 'https://github.com/the-shop/mitnc',
      documentation_url: '/docs/DOCUMENTACION_COLABORADORES.md',
      schema_version: '2026.1',
      timezone: 'America/Guayaquil',
      human_in_the_loop_invariants: [
        'AI copilots and external connectors NEVER flip centers.verification_status to verified autonomously.',
        'Citizen social/RSS submissions ALWAYS enter citizen_reports in verification_status=pending_review.',
        'Public endpoints (.json, .geojson, .lnd) strictly redact PII per Ecuador LOPDP (lopdp-ec-2026.1).',
        'All external URLs must pass HTTPS + DNS anti-SSRF UrlGuard validation before outbound fetch.',
      ],
      roles: TACTICAL_ROLES,
      workflows: AGENTIC_WORKFLOWS,
      connectors: INTEGRATION_CONNECTORS.map(({ payloadExample: _p, ...meta }) => meta),
    });
  });
}
