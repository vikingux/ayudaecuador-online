import type { PreviewCenter } from '../src/types/sitedeck.ts';
import { SECTOR_PRIORITY_ORDER } from '../src/types/sitedeck.ts';

export type AiPriority = 'critico' | 'medio' | 'bajo';

const MAX_PER_MIN = Number(process.env.AI_MAX_CALLS_PER_MIN || 12);
const MAX_PER_HOUR = Number(process.env.AI_MAX_CALLS_PER_HOUR || 80);

const callTimestamps: number[] = [];
const queryCache = new Map<string, { expiresAt: number; payload: unknown }>();
const stats = {
  rules_handled: 0,
  lnd_cache_hits: 0,
  ai_calls_used: 0,
  ai_calls_blocked: 0,
};

function pruneTimestamps(now: number): void {
  const cutoff = now - 3_600_000;
  while (callTimestamps.length > 0 && callTimestamps[0] < cutoff) {
    callTimestamps.shift();
  }
}

export function classifyAiPriority(text: string): AiPriority {
  if (/atrapad|herid|fiebre|niñ[oa]|bebe|bebé|rescate|helic|puente|colaps|urgente|emergencia|falso|desment|evidencia/i.test(text)) {
    return 'critico';
  }
  if (/agua|medicin|alberg|insulina|carpa|inundac|desliz/i.test(text)) {
    return 'medio';
  }
  return 'bajo';
}

export function checkAiBudget(priority: AiPriority): {
  allowed: boolean;
  reason: string;
  remainingHour: number;
} {
  const now = Date.now();
  pruneTimestamps(now);
  const usedHour = callTimestamps.length;
  const usedMin = callTimestamps.filter((t) => t >= now - 60_000).length;

  // Reserve top 30% of hourly budget strictly for critical tasks (vida/rescate/evidencia dudosa)
  const effectiveHourCap =
    priority === 'critico'
      ? MAX_PER_HOUR
      : priority === 'medio'
        ? Math.floor(MAX_PER_HOUR * 0.85)
        : Math.floor(MAX_PER_HOUR * 0.7);

  if (usedMin >= MAX_PER_MIN) {
    stats.ai_calls_blocked += 1;
    return { allowed: false, reason: 'rate_limit_minute', remainingHour: Math.max(0, MAX_PER_HOUR - usedHour) };
  }
  if (usedHour >= effectiveHourCap) {
    stats.ai_calls_blocked += 1;
    return {
      allowed: false,
      reason: priority === 'critico' ? 'hourly_cap_reached' : 'reserved_for_critical',
      remainingHour: Math.max(0, MAX_PER_HOUR - usedHour),
    };
  }
  return { allowed: true, reason: 'ok', remainingHour: Math.max(0, MAX_PER_HOUR - usedHour) };
}

export function recordAiCallUsed(): void {
  callTimestamps.push(Date.now());
  stats.ai_calls_used += 1;
}

export function recordRulesHandled(): void {
  stats.rules_handled += 1;
}

export function getCachedAiResponse<T>(key: string): T | null {
  const entry = queryCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    queryCache.delete(key);
    return null;
  }
  stats.lnd_cache_hits += 1;
  return entry.payload as T;
}

export function setCachedAiResponse(key: string, payload: unknown, ttlMs = 600_000): void {
  if (queryCache.size >= 200) {
    const firstKey = queryCache.keys().next().value;
    if (firstKey) queryCache.delete(firstKey);
  }
  queryCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

export function getAiBudgetSnapshot() {
  const now = Date.now();
  pruneTimestamps(now);
  const usedHour = callTimestamps.length;
  const usedMin = callTimestamps.filter((t) => t >= now - 60_000).length;
  const totalRequests = stats.rules_handled + stats.lnd_cache_hits + stats.ai_calls_used;
  const saved = stats.rules_handled + stats.lnd_cache_hits;
  return {
    policy: 'rules_and_lnd_first_ai_only_critical',
    limits: { max_per_min: MAX_PER_MIN, max_per_hour: MAX_PER_HOUR, reserved_critical_pct: 30 },
    current: { used_last_min: usedMin, used_last_hour: usedHour, remaining_hour: Math.max(0, MAX_PER_HOUR - usedHour) },
    counters: { ...stats, total_handled: totalRequests, estimated_savings_pct: totalRequests ? Math.round((saved / totalRequests) * 100) : 100 },
  };
}

// Deterministic rules + public-first local matching (0 AI tokens!)
export function triageCitizenQueryByRules(query: string, centers: PreviewCenter[]): {
  answer: string;
  recommended_slugs: string[];
  practical_tip: string;
  confident: boolean;
} {
  const q = query.toLowerCase();
  const categoryKeywords: Record<string, string[]> = {
    agua: ['agua', 'botell', 'potabil', 'filtro', 'hidrat'],
    alimentos: ['aliment', 'comida', 'enlatad', 'arroz', 'víver', 'viver', 'fórmula', 'formula', 'kit'],
    saneamiento: ['pañal', 'panal', 'aseo', 'higien', 'cloro', 'toalla', 'repelente'],
    medicina: ['medicin', 'farmac', 'insulina', 'primeros auxilios', 'salud', 'fiebre'],
    ropa: ['ropa', 'bota', 'abrigo', 'poncho', 'calzad', 'cobija'],
    albergue: ['carpa', 'colch', 'alberg', 'lona'],
    veterinaria: ['mascot', 'perro', 'gato', 'balancead', 'veterinar'],
    rescate: ['rescat', 'bote', 'chaleco', 'cuerda', 'camilla'],
    energia: ['generador', 'energ', 'lintern', 'bater'],
    logistica: ['camion', '4x4', 'transport', 'logístic', 'logistic'],
  };

  const matchedCats = Object.entries(categoryKeywords)
    .filter(([, kws]) => kws.some((k) => q.includes(k)))
    .map(([cat]) => cat);

  const matchedProvinces = Array.from(new Set(centers.map((c) => c.province))).filter((p) =>
    q.includes(p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')) ||
    q.includes(p.toLowerCase())
  );
  const coastalHint = /\bcosta\b/.test(q);
  const coastalSet = new Set(['Guayas', 'Manabí', 'Esmeraldas', 'El Oro', 'Santa Elena', 'Los Ríos']);

  const scored = centers
    .filter((c) => c.operational_status === 'activo' || c.operational_status === 'por_confirmar')
    .map((c) => {
      let score = 0;
      if (matchedProvinces.includes(c.province)) score += 35;
      else if (coastalHint && coastalSet.has(c.province)) score += 20;
      for (const cat of matchedCats) {
        if (c.accepted_types.includes(cat as never)) score += 12;
        if (c.needs.some((n) => n.category === cat && n.urgency === 'critica')) score += 16;
        else if (c.needs.some((n) => n.category === cat && n.urgency === 'alta')) score += 10;
      }
      // Strict public-first priority tie-breaker
      const sectorBonus = (3 - (SECTOR_PRIORITY_ORDER[c.sector] ?? 3)) * 5;
      score += sectorBonus;
      if (c.official_source_url) score += 4;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const top = scored.map((s) => s.c);
  const confident = matchedCats.length > 0 || matchedProvinces.length > 0 || coastalHint;

  return {
    answer: top.length
      ? `Priorizando centros públicos oficiales, puedes dirigir tu aporte a: ${top
          .map((c) => `${c.name} (${c.province}${c.operational_status === 'por_confirmar' ? ', por confirmar' : ''})`)
          .join('; ')}.`
      : 'No se encontraron centros abiertos con ese criterio; revisa los puntos oficiales MTDH y Casas Legislativas en el mapa.',
    recommended_slugs: top.map((c) => c.slug),
    practical_tip:
      'Entrega insumos sellados y con fecha vigente; al llegar genera o escanea el código QR interno (/r/...) para dejar constancia verificable.',
    confident,
  };
}

// Portable SQL DDL tailored for MariaDB 10.6 / cPanel (2 GB RAM, 30 Entry Processes) & SQLite
export const PORTABLE_SQL_SCHEMA = `-- ayudaecuador.online — Esquema portable Fase 1 (MariaDB 10.6 / compatible SQLite)
-- Optimizado para cPanel (2 GB RAM, max_user_connections <= 30 Entry Processes)
-- Nota estricta: Fase 2 (Personas y mascotas) permanece en una BD separada sin FK cruzadas.

CREATE TABLE IF NOT EXISTS short_links (
  code              VARCHAR(48)  PRIMARY KEY,
  kind              VARCHAR(24)  NOT NULL, -- center | donation_lot | source_verification
  target_key        VARCHAR(80)  NOT NULL,
  canonical_path    VARCHAR(180) NOT NULL, -- /#centro-..., /#lote-..., /#fuente-...
  external_redir_url VARCHAR(255) NULL,
  status            VARCHAR(16)  NOT NULL DEFAULT 'activo', -- activo | revocado
  scan_count        INT UNSIGNED NOT NULL DEFAULT 0,
  created_by_role   VARCHAR(32)  NOT NULL,
  revoked_reason    VARCHAR(240) NULL,
  created_at        DATETIME     NOT NULL,
  last_scanned_at   DATETIME     NULL,
  INDEX idx_sl_kind_target (kind, target_key),
  INDEX idx_sl_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trusted_sources (
  id                  VARCHAR(64)  PRIMARY KEY,
  code                VARCHAR(32)  NOT NULL UNIQUE,
  title               VARCHAR(160) NOT NULL,
  issuer_name         VARCHAR(140) NOT NULL,
  trust_tier          TINYINT      NOT NULL, -- 1=Estado, 2=GAD, 3=Camara/ONG, 4=Cuarentena
  trust_weight        SMALLINT     NOT NULL, -- 100 | 80 | 60 | 20 | 0
  origin_kind         VARCHAR(32)  NOT NULL,
  verification_status VARCHAR(32)  NOT NULL,
  province            VARCHAR(64)  NOT NULL,
  canton              VARCHAR(80)  NOT NULL,
  address_summary     VARCHAR(320) NOT NULL,
  evidence_sha256     CHAR(64)     NOT NULL,
  duplicate_of_code   VARCHAR(32)  NULL,
  submitted_by_role   VARCHAR(32)  NOT NULL,
  verified_by_role    VARCHAR(32)  NULL,
  short_code          VARCHAR(48)  NOT NULL,
  created_at          DATETIME     NOT NULL,
  updated_at          DATETIME     NOT NULL,
  INDEX idx_src_tier_status_prov (trust_tier, verification_status, province)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS offline_sync_queue (
  idempotency_key   VARCHAR(80)  PRIMARY KEY,
  priority_rank     TINYINT      NOT NULL, -- 1=vida/rescate, 2=infraestructura, 3=agua/salud, 4=insumos
  entity_kind       VARCHAR(32)  NOT NULL, -- infra_report | qr_confirm | source_submit
  payload_json      TEXT         NOT NULL,
  actor_role        VARCHAR(32)  NOT NULL,
  sync_state        VARCHAR(20)  NOT NULL DEFAULT 'queued', -- queued | synced | conflict
  conflict_rule     VARCHAR(40)  NOT NULL DEFAULT 'higher_verified_role_wins',
  created_at        DATETIME     NOT NULL,
  synced_at         DATETIME     NULL,
  INDEX idx_sync_priority (sync_state, priority_rank, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
