const MAX_EDGE = 1600;
const MAX_BYTES = 1_200_000;

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* algunos navegadores fallan aquí y sí pueden con <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reduce la foto y la vuelve a dibujar: eso también borra la ubicación guardada en el archivo. */
export async function shrinkPhoto(file: File): Promise<string> {
  const source = await decode(file);
  const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
  const canvas = document.createElement('canvas');
  for (let edge = MAX_EDGE, quality = 0.8; edge >= 600; edge -= 300, quality -= 0.08) {
    const scale = Math.min(1, edge / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.startsWith('data:image/jpeg') && url.length * 0.75 <= MAX_BYTES) {
      if ('close' in source) source.close();
      return url;
    }
  }
  throw new Error('photo');
}

export function newKey(): string {
  // randomUUID no existe fuera de https.
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/** `retry`: repetir lo mismo más tarde puede funcionar. `tooBig`: se rechazó por el peso de las fotos. */
export class SendError extends Error {
  constructor(message: string, readonly retry: boolean, readonly tooBig = false) { super(message); }
}

const OFFLINE = 'No se pudo enviar. Revisa tu conexión e inténtalo otra vez.';

/** XMLHttpRequest porque informa cuánto se ha subido, que en una red lenta importa. */
export interface Sent { id: string; photos_saved?: number }
export function sendReport(payload: unknown, onProgress: (percent: number) => void, url = '/api/v1/quick-reports'): Promise<Sent> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new SendError(OFFLINE, true));
    xhr.ontimeout = () => reject(new SendError(OFFLINE, true));
    xhr.onload = () => {
      let body: { id?: unknown; error?: unknown; photos_saved?: number } = {};
      try {
        body = JSON.parse(xhr.responseText) ?? {};
      } catch {
        /* un proxy o portal de wifi puede responder HTML */
      }
      if (xhr.status >= 200 && xhr.status < 300 && typeof body.id === 'string') resolve({ id: body.id, photos_saved: body.photos_saved });
      else if (xhr.status === 429) reject(new SendError('Hay muchos envíos en este momento. Espera un minuto e inténtalo otra vez.', true));
      else if (xhr.status === 413) reject(new SendError('Las fotos pesan demasiado. Quita una e inténtalo otra vez.', false, true));
      else if (xhr.status >= 400 && typeof body.error === 'string') reject(new SendError(body.error, xhr.status >= 500));
      else reject(new SendError('No pudimos confirmar que se guardó. Inténtalo otra vez.', true));
    };
    xhr.send(JSON.stringify(payload));
  });
}
