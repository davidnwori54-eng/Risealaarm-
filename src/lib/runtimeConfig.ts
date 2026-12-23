import { Capacitor } from '@capacitor/core';

export const PUBLISHED_WEB_URL =
  'https://ais-pre-wptlasyp5bty7irpyuiy4n-782718205555.europe-west1.run.app';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Returns the backend origin for /api/* calls.
 * - On web/PWA: empty string so requests remain relative to the active host.
 * - On native Android/iOS: points to the published RiseUp web server (or VITE_API_BASE_URL override).
 */
export function getApiBaseUrl(): string {
  if (!isNativePlatform()) return '';
  const override = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  const base = override && /^https:\/\//i.test(override) ? override : PUBLISHED_WEB_URL;
  return base.replace(/\/+$/, '');
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalized}`;
}

/**
 * Returns the public shareable web origin (used for Accountability Partner invite links).
 */
export function getPublicAppOrigin(): string {
  if (isNativePlatform()) {
    return getApiBaseUrl() || PUBLISHED_WEB_URL;
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return PUBLISHED_WEB_URL;
}
