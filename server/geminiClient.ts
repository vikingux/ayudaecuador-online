import { GoogleGenAI } from '@google/genai';

/** Cliente de Gemini y limpieza de lo que se le envía. */

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---------------------------------------------------------------------------
// 3. Live Gemini AI: Entity Verification Copilot for super_admin
// ---------------------------------------------------------------------------
/** Tapa cédulas, RUC y teléfonos escritos dentro de un texto, aunque lleven espacios o guiones. */
export const hideLongNumbers = (text: string) =>
  text.replace(/\+?\d(?:[\s-]?\d){8,14}/g, '[número oculto]');
