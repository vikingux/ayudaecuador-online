import { type Express } from 'express';
import path from 'node:path';
import { createInamhiSource, readCantons } from '../inamhiAlerts.ts';
import { createRainSource, readCantonPoints } from '../rainForecast.ts';

/** Alertas del INAMHI y lluvia prevista. */

const loadInamhi = createInamhiSource({ cantons: () => readCantons(path.join(process.cwd(), 'public/geo/cantones.geojson')) });

const loadRain = createRainSource({ cantons: () => readCantonPoints(path.join(process.cwd(), 'public/geo/cantones.geojson')) });

export function registerWeatherRoutes(app: Express): void {
  /** Alertas vigentes del INAMHI con su zona. Sin conexión con el INAMHI responde la última lectura, o una lista vacía. */
  app.get('/api/public/inamhi', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(await loadInamhi());
  });

  /** Lluvia prevista por cantón. Las visitas leen lo guardado: no generan consultas a Open-Meteo. */
  app.get('/api/public/rain-forecast', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(await loadRain());
  });
}
