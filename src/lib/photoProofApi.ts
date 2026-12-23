import { auth } from './firebase';
import { apiUrl } from './runtimeConfig';

export interface ReadPhotoVerifyResponse {
  isPage: boolean;
  reason: string;
}

export interface ReadPhotoVerifyError extends Error {
  fallbackRecommended?: boolean;
}

const MAX_IMAGE_DIM = 1024;
const JPEG_QUALITY = 0.78;
const CLIENT_TIMEOUT_MS = 15_000;

/**
 * Compresses an image file purely in memory via canvas and returns raw base64 JPEG.
 * Nothing is written to localStorage, IndexedDB, or any server storage.
 */
export async function compressPhotoToBase64(
  file: File
): Promise<{ imageBase64: string; mimeType: 'image/jpeg' }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected photo.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round((img.width || 1) * scale));
    const targetH = Math.max(1, Math.round((img.height || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not supported on this device.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const commaIdx = dataUrl.indexOf(',');
    const imageBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    // Clear canvas buffer immediately
    canvas.width = 0;
    canvas.height = 0;

    return { imageBase64, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function verifyReadPhoto(
  imageBase64: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  externalSignal?: AbortSignal,
  habitContext?: { habitName?: string; habitNotes?: string }
): Promise<ReadPhotoVerifyResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    const err: ReadPhotoVerifyError = new Error('Please sign in to verify your photo.');
    err.fallbackRecommended = true;
    throw err;
  }

  const idToken = await currentUser.getIdToken();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const payload: Record<string, string> = { imageBase64, mimeType };
  if (habitContext?.habitName && habitContext.habitName.trim().length >= 2) {
    payload.habitName = habitContext.habitName.trim().slice(0, 50);
    if (habitContext.habitNotes && habitContext.habitNotes.trim()) {
      payload.habitNotes = habitContext.habitNotes.trim().slice(0, 200);
    }
  }

  try {
    const response = await fetch(apiUrl('/api/verify-read-photo'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      isPage?: unknown;
      reason?: unknown;
      error?: unknown;
      fallbackRecommended?: unknown;
    };

    if (!response.ok) {
      const err: ReadPhotoVerifyError = new Error(
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : 'Photo check failed. You can retry or switch to timer and taps.'
      );
      err.fallbackRecommended = Boolean(data.fallbackRecommended ?? true);
      throw err;
    }

    return {
      isPage: Boolean(data.isPage),
      reason:
        typeof data.reason === 'string' && data.reason.trim()
          ? data.reason.trim()
          : data.isPage
          ? 'Page verified!'
          : 'Please take a clearer photo of an open page.',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const timeoutErr: ReadPhotoVerifyError = new Error(
        'Photo check timed out. You can try again or switch to timer and taps.'
      );
      timeoutErr.fallbackRecommended = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
