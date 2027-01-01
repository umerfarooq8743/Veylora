import axios from 'axios';

/**
 * Central API client.
 * - Access token lives in memory only (never localStorage).
 * - The refresh token is an httpOnly cookie scoped to /api/auth; refresh is single-flight.
 * - Every error is normalised to ApiError { status, code, message, details }.
 */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

let accessToken = null;
let refreshPromise = null;
let onSessionExpired = () => {};

export const tokenStore = {
  get: () => accessToken,
  set: (token) => {
    accessToken = token || null;
  },
  clear: () => {
    accessToken = null;
  }
};

export function setSessionExpiredHandler(handler) {
  onSessionExpired = handler;
}

export class ApiError extends Error {
  /** @param {{ status?: number, code?: string, message?: string, details?: Array<{ path: string, message: string }> }} [options] */
  constructor({ status = 0, code = 'NETWORK_ERROR', message = 'Network error. Check your connection.', details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Maps 422 validation details to { fieldPath: message }. */
  get fieldErrors() {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(this.details.filter((item) => item.path).map((item) => [item.path, item.message]));
  }
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30_000,
  headers: { 'X-Veylora-Client': 'web' }
});

http.interceptors.request.use((config) => {
  if (accessToken && !config.headers.Authorization) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

/** Tabs share one refresh cookie, so only one tab refreshes at a time where the browser supports locks. */
const oneTabAtATime = (task) => (navigator.locks ? navigator.locks.request('veylora-refresh', task) : task());

export async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = oneTabAtATime(() => http.post('/auth/refresh', null, /** @type {import('axios').AxiosRequestConfig} */ ({ _skipAuthRefresh: true })))
      .then((response) => {
        tokenStore.set(response.data.data.accessToken);
        return response.data.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

const REFRESHABLE = new Set(['TOKEN_EXPIRED', 'INVALID_TOKEN', 'UNAUTHORIZED', 'SESSION_INVALID']);

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (axios.isCancel(error)) return Promise.reject(error);
    const original = error.config || {};
    const status = error.response?.status;
    const code = error.response?.data?.error?.code;

    if (status === 401 && !original._retried && !original._skipAuthRefresh && REFRESHABLE.has(code) && accessToken) {
      original._retried = true;
      try {
        await refreshSession();
        original.headers.Authorization = `Bearer ${accessToken}`;
        return http(original);
      } catch {
        tokenStore.clear();
        onSessionExpired();
      }
    }

    let payload = error.response?.data;
    if (payload instanceof Blob) {
      try {
        payload = JSON.parse(await payload.text());
      } catch {
        payload = null;
      }
    }
    const apiError = payload?.error;
    return Promise.reject(
      new ApiError(
        error.response
          ? { status, code: apiError?.code || 'HTTP_ERROR', message: apiError?.message || 'Something went wrong.', details: apiError?.details }
          : { message: error.code === 'ECONNABORTED' ? 'The request timed out.' : undefined }
      )
    );
  }
);

/** Unwraps the { success, data, meta } envelope. */
async function unwrap(promise) {
  const response = await promise;
  return response.data?.meta ? { data: response.data.data, meta: response.data.meta } : response.data?.data;
}

export const api = {
  get: (url, params, config) => unwrap(http.get(url, { params, ...config })),
  list: async (url, params, config) => {
    const response = await http.get(url, { params, ...config });
    return { items: response.data.data, meta: response.data.meta || {} };
  },
  post: (url, body, config) => unwrap(http.post(url, body, config)),
  patch: (url, body, config) => unwrap(http.patch(url, body, config)),
  put: (url, body, config) => unwrap(http.put(url, body, config)),
  delete: (url, config) => unwrap(http.delete(url, config)),
  upload: (url, file, params) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(http.post(url, form, { params }));
  },
  /** Downloads a file response (CSV exports) via an object URL. */
  download: async (url, params, fallbackName = 'export.csv') => {
    const response = await http.get(url, { params, responseType: 'blob' });
    const disposition = response.headers['content-disposition'] || '';
    const name = /filename="?([^"]+)"?/.exec(disposition)?.[1] || fallbackName;
    const href = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
};
