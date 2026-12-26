// Respuesta inventada de Open-Meteo, con la misma forma que la real. Con `node --import` reemplaza la red del servidor de prueba.
export const API = 'https://api.open-meteo.com/';
const DIA = 24 * 3_600_000;
/** Fecha en Ecuador (UTC-5) tantos días después. */
export const fecha = (ahora, dias = 0) => new Date(ahora - 5 * 3_600_000 + dias * DIA).toISOString().slice(0, 10);

/**
 * Un lugar por cada coordenada pedida. `mm(i)` da la lluvia de los tres días; cae toda por la tarde, de 12:00 a 18:00.
 * @param {string} url @param {number} ahora @param {(i: number) => number[]} mm
 */
export function respuesta(url, ahora, mm = () => [0, 0, 0]) {
  const pedidos = new URL(url).searchParams.get('latitude').split(',').length;
  return Array.from({ length: pedidos }, (_, i) => ({
    latitude: -1, longitude: -80, timezone: 'America/Guayaquil',
    daily_units: { time: 'iso8601', precipitation_sum: 'mm' },
    daily: { time: [0, 1, 2].map((d) => fecha(ahora, d)), precipitation_sum: mm(i) },
    hourly_units: { time: 'iso8601', precipitation: 'mm' },
    hourly: {
      time: [0, 1, 2].flatMap((d) => Array.from({ length: 24 }, (_h, h) => `${fecha(ahora, d)}T${String(h).padStart(2, '0')}:00`)),
      precipitation: mm(i).flatMap((v) => Array.from({ length: 24 }, (_h, h) => (h > 12 && h <= 18 ? v / 6 : 0))),
    },
  }));
}

if (process.env.LLUVIA_DE_PRUEBA) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => (String(input).startsWith(API)
    ? Response.json(respuesta(String(input), Date.now(), () => [12.4, 60, 0]))
    : real(input, init));
}
