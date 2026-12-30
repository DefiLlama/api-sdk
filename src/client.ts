import {
  ApiError,
  ApiKeyRequiredError,
  NotFoundError,
  RateLimitError,
} from "./errors.js";

/**
 * Configuration options for the DefiLlama client.
 */
export interface DefiLlamaConfig {
  /**
   * Pro API key for accessing premium endpoints.
   * Get your key at https://defillama.com/pro-api
   */
  apiKey?: string;

  /**
   * Request timeout in milliseconds.
   * @default 30000
   */
  timeout?: number;
}

export type BaseUrl = "main" | "v2" | "bridges" | "coins" | "stablecoins";

const BASE_URLS = {
  main: "https://api.llama.fi",
  v2: "https://api.llama.fi/v2",
  pro: "https://pro-api.llama.fi",
  bridges: "https://bridges.llama.fi",
  coins: "https://coins.llama.fi",
  stablecoins: "https://stablecoins.llama.fi",
} as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : undefined;
  }

  const parts =
    /^(\w{3}), (\d{2}) (\w{3}) (\d{4}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(value) ??
    /^(\w+), (\d{2})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(value);
  let weekday, day, month, year, time;
  if (parts) {
    [, weekday, day, month, year, time] = parts;
  } else {
    const asctime = /^(\w{3}) (\w{3}) ( \d|\d{2}) (\d{2}:\d{2}:\d{2}) (\d{4})$/.exec(value);
    if (!asctime) return undefined;
    [, weekday, month, day, time, year] = asctime;
  }

  const monthIndex = MONTHS.indexOf(month);
  const [hours, minutes, seconds] = time.split(":").map(Number);
  if (monthIndex < 0 || hours > 23 || minutes > 59 || seconds > 60) return undefined;

  const now = Date.now();
  const date = new Date(0);
  // Keep the original date and weekday until validated, since Date rolls :60 forward.
  const leapSecondMs = seconds === 60 ? 1000 : 0;
  date.setUTCHours(hours, minutes, Math.min(seconds, 59));
  const rfc850 = year.length === 2;
  if (rfc850) {
    // Choose the latest matching year no more than 50 years ahead (RFC 9110 §5.6.7).
    const cutoff = new Date(now);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() + 50);
    const candidate = Math.floor(cutoff.getUTCFullYear() / 100) * 100 + Number(year);
    date.setUTCFullYear(candidate, monthIndex, Number(day));
    if (date.getTime() + leapSecondMs > cutoff.getTime()) {
      date.setUTCFullYear(candidate - 100, monthIndex, Number(day));
    }
  } else {
    date.setUTCFullYear(Number(year), monthIndex, Number(day));
  }

  const expected = WEEKDAYS[date.getUTCDay()];
  if (date.getUTCFullYear() < 1900 || date.getUTCDate() !== Number(day)) return undefined;
  if (weekday !== (rfc850 ? expected : expected.slice(0, 3))) return undefined;

  const timestamp = date.getTime() + leapSecondMs;
  if (seconds === 60 && new Date(timestamp).getUTCMonth() === monthIndex) return undefined;
  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

export class BaseClient {
  private apiKey?: string;
  private timeout: number;

  constructor(config: DefiLlamaConfig = {}) {
    this.apiKey = config.apiKey;
    this.timeout = config.timeout ?? 30000;
  }

  get hasApiKey(): boolean {
    return !!this.apiKey;
  }

  getApiKey(): string | undefined {
    return this.apiKey;
  }

  private buildUrl(
    endpoint: string,
    requiresAuth: boolean,
    base: BaseUrl = "main",
    apiNamespace: string = "api"
  ): string {
    if (base === "v2") {
      if (!this.apiKey) {
        throw new ApiKeyRequiredError(endpoint);
      }
      return `${BASE_URLS.pro}/${this.apiKey}/api/v2${endpoint}`;
    }

    if (base === "bridges") {
      if (!this.apiKey) {
        throw new ApiKeyRequiredError(endpoint);
      }
      return `${BASE_URLS.pro}/${this.apiKey}/bridges${endpoint}`;
    }

    if (base === "coins") {
      return `${BASE_URLS.coins}${endpoint}`;
    }

    if (base === "stablecoins") {
      return `${BASE_URLS.stablecoins}${endpoint}`;
    }

    if (requiresAuth) {
      if (!this.apiKey) {
        throw new ApiKeyRequiredError(endpoint);
      }
      const namespace = apiNamespace ? `/${apiNamespace}` : "";
      return `${BASE_URLS.pro}/${this.apiKey}${namespace}${endpoint}`;
    }

    return `${BASE_URLS.main}${endpoint}`;
  }

  private async handleResponse<T>(response: Response, endpoint: string): Promise<T> {
    if (response.ok) {
      return response.json() as Promise<T>;
    }

    const text = await response.text();

    if (response.status === 404) {
      throw new NotFoundError(endpoint);
    }

    if (response.status === 429) {
      throw new RateLimitError(parseRetryAfter(response.headers.get("Retry-After")));
    }

    let errorBody: unknown = text;
    try {
      errorBody = JSON.parse(text);
    } catch {
      // keep as text
    }

    throw new ApiError(response.status, `API request failed: ${response.statusText}`, errorBody);
  }

  async get<T>(
    endpoint: string,
    options: {
      params?: Record<string, string | number | boolean | string[] | undefined>;
      requiresAuth?: boolean;
      base?: BaseUrl;
      apiNamespace?: string;
    } = {}
  ): Promise<T> {
    const { params, requiresAuth = false, base = "main", apiNamespace = "api" } = options;

    let url = this.buildUrl(endpoint, requiresAuth, base, apiNamespace);

    if (params) {
      const searchParams = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined) continue;
        // Arrays are sent as repeated params: key=a&key=b
        for (const v of Array.isArray(value) ? value : [value]) {
          searchParams.append(key, String(v));
        }
      }
      const queryString = searchParams.toString();
      if (queryString) {
        url += `?${queryString}`;
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: controller.signal,
      });

      return this.handleResponse<T>(response, endpoint);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async post<T>(
    endpoint: string,
    body: unknown,
    options: {
      requiresAuth?: boolean;
      base?: BaseUrl;
      apiNamespace?: string;
    } = {}
  ): Promise<T> {
    const { requiresAuth = false, base = "main", apiNamespace = "api" } = options;

    const url = this.buildUrl(endpoint, requiresAuth, base, apiNamespace);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      return this.handleResponse<T>(response, endpoint);
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
