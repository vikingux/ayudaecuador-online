import { type Express } from 'express';
import { isTeam } from '../auth/routeGuards.ts';
import { createCommunityIdea, listCommunityIdeas, voteCommunityIdea } from '../communityStore.ts';
import { appendAuditLog } from '../governanceStore.ts';
import { createRateLimiter } from '../rateLimit.ts';

/** Ideas de la comunidad. */

export function registerCommunityRoutes(app: Express): void {
  // Community Public Roadmap & Ideas Mailbox
  app.get('/api/v1/community/ideas', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const ideas = listCommunityIdeas(status || undefined).filter((idea) => !idea.unreviewed || isTeam(req));
    res.json({ count: ideas.length, ideas });
  });

  app.post('/api/v1/community/ideas', createRateLimiter('community_ideas', 10, 60_000), (req, res) => {
    const result = createCommunityIdea({
      title: String(req.body?.title || ''),
      summary: String(req.body?.summary || ''),
      category: String(req.body?.category || ''),
      author_label: typeof req.body?.author_label === 'string' ? req.body.author_label : undefined,
    });
    if (result === 'not_saved') {
      res.status(503).json({ error: 'No se pudo guardar tu propuesta. Vuelve a intentarlo.' });
      return;
    }
    if ('error' in result) {
      res.status(422).json(result);
      return;
    }
    appendAuditLog({
      actor_role: 'public',
      actor_label: result.author_label,
      ip: req.ip,
      user_agent: req.get('user-agent'),
      action: 'community.idea.submitted',
      target_type: 'community_idea',
      target_id: result.code,
      note: result.title,
    });
    res.status(201).json({ idea: result });
  });

  app.post('/api/v1/community/ideas/:id/vote', createRateLimiter('community_votes', 30, 60_000), (req, res) => {
    const vote = voteCommunityIdea(req.params.id, req.ip ?? '', req.get('user-agent') ?? '');
    if (vote === 'not_saved') {
      res.status(503).json({ error: 'No se pudo guardar tu apoyo. Vuelve a intentarlo.' });
      return;
    }
    if (!vote) {
      res.status(404).json({ error: 'Propuesta no encontrada o descartada.' });
      return;
    }
    if (!vote.counted) {
      res.status(409).json({ error: 'Ya apoyaste esta idea.', idea: vote.idea });
      return;
    }
    res.json({ idea: vote.idea });
  });
}
