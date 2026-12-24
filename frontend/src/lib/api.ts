import { ApiError } from "./apiError";
import { localRequest, type LocalRequestOptions } from "./local/localApi";

export { ApiError };

const TOKEN_KEY = "paisa_token";
const USER_KEY = "paisa_user";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
const localDisabled = import.meta.env.VITE_LOCAL_API === "false";

/**
 * True when the app is running without a separate backend (GitHub Pages mode).
 * Set VITE_LOCAL_API=false to force the same-origin backend in local full-stack builds.
 */
export const isLocalApi = API_BASE === "" && !localDisabled;

/** Build an absolute URL for an API path (or a link served by the API). */
export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setSession(token: string, user: unknown): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function validationMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          const msg = String((item as { msg: unknown }).msg);
          return msg.replace(/^Value error,\s*/i, "");
        }
        return null;
      })
      .filter(Boolean) as string[];
    return messages.length ? messages.join(" ") : null;
  }
  return null;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (isLocalApi) {
    try {
      return await localRequest<T>(path, options as LocalRequestOptions);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && !path.startsWith("/auth/")) {
        window.dispatchEvent(new Event("paisa:unauthorized"));
      }
      throw error;
    }
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(`/api${path}`), {
      method: options.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("Could not reach the server. Check that the backend is running.", 0);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data
        ? (data as { detail: unknown }).detail
        : null;
    const message = validationMessage(detail) ?? "Something went wrong. Please try again.";

    if (response.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new Event("paisa:unauthorized"));
    }
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const api = {
  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return request<T>(path, { method: "GET", signal });
  },
  post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: "POST", body: body ?? {} });
  },
  patch<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: "PATCH", body });
  },
  delete<T = void>(path: string): Promise<T> {
    return request<T>(path, { method: "DELETE" });
  },
  upload<T>(path: string, formData: FormData, onProgress?: (message: string) => void): Promise<T> {
    return request<T>(path, { method: "POST", formData, onProgress });
  },
};
