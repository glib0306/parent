import axios, { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import type {
  ApiEnvelope,
  ApiErrorBody,
  ApiErrorCode,
  ApiErrorDetail,
  AuthResponse,
  AuthUser,
  Paged,
} from '@/interfaces';

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');

/* ------------------------------------------------------------------ */
/* Typed error                                                         */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: ApiErrorDetail[];

  constructor(code: ApiErrorCode, message: string, status: number, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  /** First validation message for a given field path, if any. */
  fieldError(path: string): string | undefined {
    const hit = this.details.find((d) => d.path === path);
    return hit ? hit.message : undefined;
  }
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof (value as ApiErrorBody).error === 'object' &&
    (value as ApiErrorBody).error !== null
  );
}

const STATUS_TO_CODE: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  503: 'AI_UNAVAILABLE',
};

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<unknown>;
    const res = axErr.response;
    if (!res) {
      return new ApiError(
        'NETWORK_ERROR',
        'Unable to reach the server. Check your connection and try again.',
        0,
      );
    }
    const raw = res.data as { code?: unknown; message?: unknown } | null;
    if (!isErrorBody(res.data) && raw && typeof raw === 'object' && typeof raw.code === 'string') {
      // Tolerate a bare `{ code, message }` body (API.md writes some v1.1 errors this way).
      return new ApiError(
        raw.code as ApiErrorCode,
        typeof raw.message === 'string' ? raw.message : `Request failed (${res.status})`,
        res.status,
      );
    }
    if (isErrorBody(res.data)) {
      const e = res.data.error;
      return new ApiError(
        e.code || STATUS_TO_CODE[res.status] || 'INTERNAL_ERROR',
        e.message || 'Request failed',
        res.status,
        Array.isArray(e.details) ? e.details : [],
      );
    }
    return new ApiError(
      STATUS_TO_CODE[res.status] || 'INTERNAL_ERROR',
      res.status >= 500 ? 'The server encountered an error. Please try again later.' : `Request failed (${res.status})`,
      res.status,
    );
  }
  if (err instanceof Error) return new ApiError('INTERNAL_ERROR', err.message, 0);
  return new ApiError('INTERNAL_ERROR', 'Unexpected error', 0);
}

/* ------------------------------------------------------------------ */
/* In-memory access token (never persisted to storage)                 */
/* ------------------------------------------------------------------ */

let accessToken: string | null = null;

export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token;
  },
  clear: (): void => {
    accessToken = null;
  },
};

/**
 * Non-sensitive marker ("a refresh cookie probably exists") kept in
 * localStorage. Without it the app skips the startup POST /auth/refresh,
 * so anonymous visitors never trigger an expected-but-noisy 401.
 */
const SESSION_HINT_KEY = 'slppcs.session';
export const sessionHint = {
  has: (): boolean => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(SESSION_HINT_KEY) === '1';
    } catch (e) {
      return false;
    }
  },
  set: (): void => {
    try {
      window.localStorage.setItem(SESSION_HINT_KEY, '1');
    } catch (e) {
      /* storage unavailable */
    }
  },
  clear: (): void => {
    try {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    } catch (e) {
      /* storage unavailable */
    }
  },
};

type SessionListener = {
  onRefreshed?: (user: AuthUser) => void;
  onExpired?: () => void;
  /** Any non-auth endpoint answered 403 PASSWORD_CHANGE_REQUIRED. */
  onPasswordChangeRequired?: () => void;
};
let sessionListener: SessionListener = {};

/** AuthContext registers here to learn about silent refreshes / expiry. */
export function setSessionListener(listener: SessionListener): void {
  sessionListener = listener;
}

/* ------------------------------------------------------------------ */
/* Axios instance                                                      */
/* ------------------------------------------------------------------ */

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
  _skipAuthRefresh?: boolean;
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30000,
  headers: {
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json',
  },
});

http.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Single in-flight refresh. Concurrent 401s all await the same promise and are
 * replayed once it resolves (i.e. they are queued behind it).
 */
let refreshPromise: Promise<AuthResponse> | null = null;

export function refreshSession(): Promise<AuthResponse> {
  if (!refreshPromise) {
    const cfg: AxiosRequestConfig & { _skipAuthRefresh: boolean } = { _skipAuthRefresh: true };
    refreshPromise = http
      .post<ApiEnvelope<AuthResponse>>('/auth/refresh', undefined, cfg)
      .then((res) => {
        const payload = res.data.data;
        tokenStore.set(payload.accessToken);
        sessionHint.set();
        if (sessionListener.onRefreshed) sessionListener.onRefreshed(payload.user);
        return payload;
      })
      .catch((err) => {
        tokenStore.clear();
        sessionHint.clear();
        throw toApiError(err);
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/** Error bodies of `responseType: 'blob'` requests arrive as a Blob: turn them back into JSON. */
async function parseBlobErrorBody(error: AxiosError): Promise<void> {
  const res = error.response;
  if (!res || typeof Blob === 'undefined' || !(res.data instanceof Blob)) return;
  try {
    const text = await (res.data as Blob).text();
    (res as { data: unknown }).data = JSON.parse(text);
  } catch (e) {
    /* not JSON: keep the generic status-based message */
  }
}

const NO_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password'];

http.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    await parseBlobErrorBody(error);
    const config = error.config as RetriableConfig | undefined;
    const status = error.response ? error.response.status : 0;
    const url = (config && config.url) || '';
    const eligible =
      status === 401 &&
      config &&
      !config._retried &&
      !config._skipAuthRefresh &&
      !NO_REFRESH_PATHS.some((p) => url.indexOf(p) === 0);

    if (!eligible || !config) {
      const apiErr = toApiError(error);
      if (apiErr.code === 'PASSWORD_CHANGE_REQUIRED' && sessionListener.onPasswordChangeRequired) {
        sessionListener.onPasswordChangeRequired();
      }
      return Promise.reject(apiErr);
    }

    config._retried = true;
    try {
      const { accessToken: token } = await refreshSession();
      if (config.headers) config.headers.Authorization = `Bearer ${token}`;
      return http(config);
    } catch (refreshErr) {
      if (sessionListener.onExpired) sessionListener.onExpired();
      return Promise.reject(toApiError(error));
    }
  },
);

/* ------------------------------------------------------------------ */
/* Envelope-unwrapping helpers                                         */
/* ------------------------------------------------------------------ */

type Params = Record<string, string | number | boolean | undefined | null>;

function cleanParams(params?: Params): Params | undefined {
  if (!params) return undefined;
  const out: Params = {};
  Object.keys(params).forEach((k) => {
    const v = params[k];
    if (v !== undefined && v !== null && v !== '') out[k] = v;
  });
  return out;
}

async function run<T>(p: Promise<{ data: ApiEnvelope<T> }>): Promise<ApiEnvelope<T>> {
  try {
    const res = await p;
    return res.data;
  } catch (err) {
    throw toApiError(err);
  }
}

export async function apiGet<T>(url: string, params?: Params): Promise<T> {
  const env = await run<T>(http.get(url, { params: cleanParams(params) }));
  return env.data;
}

export async function apiGetPaged<T>(url: string, params?: Params): Promise<Paged<T>> {
  const env = await run<T[]>(http.get(url, { params: cleanParams(params) }));
  const data = Array.isArray(env.data) ? env.data : [];
  return {
    data,
    meta: env.meta || { page: 1, pageSize: data.length, total: data.length },
  };
}

export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const env = await run<T>(http.post(url, body));
  return env.data;
}

export async function apiPut<T>(url: string, body?: unknown): Promise<T> {
  const env = await run<T>(http.put(url, body));
  return env.data;
}

export async function apiDelete<T>(url: string): Promise<T> {
  const env = await run<T>(http.delete(url));
  return env.data;
}

/* ------------------------------------------------------------------ */
/* Multipart upload & binary download                                  */
/* ------------------------------------------------------------------ */

/** POST multipart/form-data; `onProgress` receives 0..100. */
export async function apiUpload<T>(url: string, form: FormData, onProgress?: (percent: number) => void): Promise<T> {
  const env = await run<T>(
    http.post(url, form, {
      timeout: 0,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    }),
  );
  return env.data;
}

function filenameFromDisposition(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch (e) {
      /* fall through */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/** Triggers a browser "save as" for a Blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

/**
 * GET a binary resource with the bearer header (so it cannot be a plain link)
 * and return it as a Blob plus the best filename available. Content-Disposition
 * is used when the API exposes it to the browser; otherwise `fallbackName`.
 */
export async function apiGetBlob(
  url: string,
  params?: Params,
  fallbackName = 'download',
): Promise<{ blob: Blob; filename: string }> {
  try {
    const res = await http.get<Blob>(url, { params: cleanParams(params), responseType: 'blob', timeout: 120000 });
    const name = filenameFromDisposition(res.headers ? res.headers['content-disposition'] : null) || fallbackName;
    return { blob: res.data, filename: name };
  } catch (err) {
    throw toApiError(err);
  }
}

/** apiGetBlob + saveBlob. */
export async function downloadFile(url: string, fallbackName: string, params?: Params): Promise<void> {
  const { blob, filename } = await apiGetBlob(url, params, fallbackName);
  saveBlob(blob, filename);
}
