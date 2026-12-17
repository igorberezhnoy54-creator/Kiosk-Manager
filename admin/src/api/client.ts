import axios from 'axios';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

const ACCESS_KEY = 'kiosk_admin_access';
const REFRESH_KEY = 'kiosk_admin_refresh';
// Ключ пользователя. Хранится здесь (а не только в AuthContext), чтобы
// forceLogout мог стереть ВСЕ auth-данные одним вызовом — иначе остаётся
// «сиротский» пользователь в localStorage и Login зацикливает редирект.
export const USER_KEY = 'kiosk_admin_user';

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  // Стираем и пользователя: иначе после forceLogout Login редиректит
  // обратно в админку (isAuthenticated=true без токенов) → цикл
  // постоянных перезагрузок страницы.
  localStorage.removeItem(USER_KEY);
}

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  const refresh = getRefreshToken();
  if (!refresh) return null;
  if (!refreshPromise) {
    refreshPromise = axios
      .post<{ access: string }>(`${API_BASE}/auth/refresh`, { refresh })
      .then((res) => {
        setTokens(res.data.access);
        return res.data.access;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function forceLogout(): void {
  clearTokens();
  if (!window.location.pathname.startsWith('/login')) {
    window.location.assign('/login');
  }
}

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    const requestUrl = config?.url ?? '';
    const isAuthEndpoint = requestUrl.includes('/auth/');

    if (status === 401 && !isAuthEndpoint && config && !config._retry) {
      config._retry = true;
      const access = await refreshAccessToken();
      if (access) {
        config.headers.Authorization = `Bearer ${access}`;
        return api.request(config);
      }
    }
    if (status === 401 && !isAuthEndpoint) {
      forceLogout();
    }
    return Promise.reject(error);
  },
);