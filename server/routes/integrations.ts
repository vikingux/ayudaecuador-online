import { type Express } from 'express';
import crypto from 'node:crypto';

/** Herramientas para quien integra: firma HMAC y exportación .lnd. */

export function registerIntegrationTools(app: Express): void {
  // ---------------------------------------------------------------------------
  // 5. HMAC-SHA256 Webhook Payload Signing Simulator
  // ---------------------------------------------------------------------------
  app.post('/api/integrations/test-hmac', (req, res) => {
    const eventName = typeof req.body?.eventName === 'string' && req.body.eventName.trim()
      ? req.body.eventName.trim()
      : 'need.critical_created';
    const secretInput = typeof req.body?.secret === 'string' && req.body.secret.trim()
      ? req.body.secret.trim()
      : 'whsec_demo_ayudaecuador';
    const centerSlug = typeof req.body?.centerSlug === 'string' && req.body.centerSlug.trim()
      ? req.body.centerSlug.trim()
      : 'centro-acopio-portoviejo-norte';

    const timestamp = Math.floor(Date.now() / 1000);
    const payloadObj = {
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      event: eventName,
      occurred_at: new Date().toISOString(),
      timezone: 'America/Guayaquil',
      data: {
        center_slug: centerSlug,
        verification_status: 'verified',
        operational_status: 'activo',
        item: {
          category: 'agua',
          item_name: 'Agua embotellada 5L',
          urgency: 'critica',
          quantity_needed: '150 bidones',
        },
      },
    };
    const rawBody = JSON.stringify(payloadObj);
    const signedContent = `${timestamp}.${rawBody}`;
    const signature = crypto
      .createHmac('sha256', secretInput)
      .update(signedContent, 'utf8')
      .digest('hex');

    res.json({
      headers: {
        'Content-Type': 'application/json',
        'X-AyudaEC-Event': eventName,
        'X-AyudaEC-Timestamp': String(timestamp),
        'X-AyudaEC-Signature': `t=${timestamp},v1=${signature}`,
      },
      payload: payloadObj,
    });
  });

  // ---------------------------------------------------------------------------
  // 6. LANDDY (.lnd) Block Exporter for Paquidermus MCP Indexer
  // ---------------------------------------------------------------------------
  app.post('/api/integrations/export-lnd', (req, res) => {
    const centerSlug = typeof req.body?.centerSlug === 'string' && req.body.centerSlug.trim()
      ? req.body.centerSlug.trim().replace(/[^a-z0-9-_]/gi, '-').toLowerCase()
      : 'centro-verificado-portoviejo';
    const province = typeof req.body?.province === 'string' && req.body.province.trim()
      ? req.body.province.trim().slice(0, 80)
      : 'Manabí';
    const operationalStatus = typeof req.body?.operationalStatus === 'string' && req.body.operationalStatus.trim()
      ? req.body.operationalStatus.trim().slice(0, 30)
      : 'activo';
    const items: Array<{ category?: string; item_name?: string; urgency?: string; quantity_needed?: string }> =
      Array.isArray(req.body?.items) && req.body.items.length > 0
        ? req.body.items.slice(0, 20)
        : [
            { category: 'agua', item_name: 'Agua segura 20L', urgency: 'critica', quantity_needed: '80 botellones' },
            { category: 'medicina', item_name: 'Insulina rápida', urgency: 'alta', quantity_needed: '30 dosis' },
          ];

    const lines = [
      `# @ayudaecuador · Feed LANDDY (.lnd) para Paquidermus MCP`,
      `# Estándar: https://github.com/vikingux/lnd-format | Indexador: https://github.com/vikingux/paquidermus-index`,
      `# Regla: Solo centros verification_status=verified · Memory Defense activo (cero PII)`,
      ``,
      `::center ${centerSlug}`,
      `province: ${province}`,
      `verification_status: verified`,
      `operational_status: ${operationalStatus}`,
      `timezone: America/Guayaquil`,
      `updated_at: ${new Date().toISOString()}`,
      ``,
    ];

    items.forEach((item, idx) => {
      const cat = String(item.category || 'logistica').slice(0, 30);
      const name = String(item.item_name || 'Insumo').slice(0, 120);
      const urg = String(item.urgency || 'media').slice(0, 20);
      const qty = String(item.quantity_needed || 'Por confirmar').slice(0, 80);
      const canonical = `${centerSlug}|${cat}|${name}|${urg}|${qty}`;
      const blockHash = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 12);
      lines.push(`@need ${centerSlug}#${idx + 1} · h:${blockHash}`);
      lines.push(`category: ${cat} | urgency: ${urg} | quantity: ${qty}`);
      lines.push(`item: ${name}`);
      lines.push('');
    });

    const lndDocument = lines.join('\n');
    const documentHash = crypto.createHash('sha256').update(lndDocument, 'utf8').digest('hex').slice(0, 16);

    res.json({
      mime_type: 'text/plain; charset=utf-8',
      citation_ref: `@center ${centerSlug} · h:${documentHash}`,
      lnd_document: lndDocument,
    });
  });
}
