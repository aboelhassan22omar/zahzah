import type { Locale } from '../types/domain';

/** Every failure an API-mode repository call can reject with. `message` is safe to show to the owner. */
export class ApiError extends Error {
  /** HTTP status. 0 = the server could not be reached. */
  readonly status: number;
  readonly code: string;
  /** Arabic text for errors the client itself words. Server-worded errors fall back to `message`. */
  readonly messageAr?: string;

  constructor(status: number, message: string, options: { code?: string; messageAr?: string } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options.code ?? (status === 0 ? 'network_error' : `http_${status}`);
    this.messageAr = options.messageAr;
  }
}

/** Owner-readable text for anything a repository call can throw. */
export function getErrorMessage(error: unknown, locale: Locale = 'en'): string {
  if (error instanceof ApiError) {
    return locale === 'ar' ? (error.messageAr ?? error.message) : error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return locale === 'ar' ? 'حصل خطأ غير متوقع. جرّب تاني.' : 'Something went wrong. Please try again.';
}

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

/** Called whenever a request is rejected with 401 after a session existed. Returns an unsubscribe function. */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export function notifySessionExpired(): void {
  for (const listener of [...sessionExpiredListeners]) listener();
}

const FALLBACK_MESSAGES: Record<number, { en: string; ar: string }> = {
  400: { en: 'Some of the details are not valid. Check them and try again.', ar: 'في بيانات مش مظبوطة. راجعها وجرّب تاني.' },
  401: { en: 'Your session has ended. Please sign in again.', ar: 'انتهت الجلسة. سجّل الدخول من جديد.' },
  403: { en: 'This request is not allowed.', ar: 'الطلب ده مش مسموح.' },
  404: { en: 'This item no longer exists. Refresh the page.', ar: 'العنصر ده مبقاش موجود. حدّث الصفحة.' },
  409: { en: 'This change conflicts with existing data.', ar: 'مينفعش تعمل كده دلوقتي. حدّث الصفحة وجرّب تاني.' },
  413: { en: 'That is too much text to send at once.', ar: 'النص طويل جداً.' },
  429: { en: 'Too many attempts. Wait a few minutes and try again.', ar: 'محاولات كتير. استنى كام دقيقة وجرّب تاني.' },
};

const SERVER_DOWN = {
  en: 'The server could not complete this request. Try again in a moment.',
  ar: 'السيرفر مقدرش يكمّل. جرّب تاني بعد شوية.',
};

function readString(body: unknown, key: string): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export async function apiRequest<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    text = await response.text();
  } catch {
    throw new ApiError(0, 'Cannot reach the ORBIT server. Check your connection and try again.', {
      messageAr: 'مش عارفين نوصل للسيرفر. شوف النت وجرّب تاني.',
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }

  if (!response.ok) {
    const fallback = FALLBACK_MESSAGES[response.status] ?? SERVER_DOWN;
    throw new ApiError(response.status, readString(parsed, 'message') ?? fallback.en, {
      code: readString(parsed, 'error'),
      // The dashboard is Arabic only: the server's own Arabic sentence, else a general one for the status.
      messageAr: readString(parsed, 'messageAr') ?? fallback.ar,
    });
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ApiError(response.status, SERVER_DOWN.en, { code: 'invalid_response', messageAr: SERVER_DOWN.ar });
  }
  return parsed as T;
}

/**
 * Sends one file as the raw request body (the backend streams it to disk), with upload progress.
 * Errors are the same ApiError values as apiRequest.
 */
export function apiUpload<T>(path: string, file: Blob, onProgress?: (share: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () =>
      reject(new ApiError(0, 'Cannot reach the ORBIT server. Check your connection and try again.', {
        messageAr: 'الرفع وقف. شوف النت وجرّب تاني.',
      }));
    xhr.onload = () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        parsed = undefined;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const fallback = xhr.status === 413
          ? { en: 'The file is too large.', ar: 'الملف كبير جداً.' }
          : (FALLBACK_MESSAGES[xhr.status] ?? SERVER_DOWN);
        reject(new ApiError(xhr.status, readString(parsed, 'message') ?? fallback.en, {
          code: readString(parsed, 'error'),
          messageAr: readString(parsed, 'messageAr') ?? fallback.ar,
        }));
        return;
      }
      if (typeof parsed !== 'object' || parsed === null) {
        reject(new ApiError(xhr.status, SERVER_DOWN.en, { code: 'invalid_response', messageAr: SERVER_DOWN.ar }));
        return;
      }
      onProgress?.(1);
      resolve(parsed as T);
    };
    xhr.send(file);
  });
}
