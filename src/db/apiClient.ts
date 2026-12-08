// =====================================================================
// apiClient.ts — central client for the Cloudflare D1 Worker backend.
// Replaces supabaseClient.ts. All online calls (auth + sync + intake)
// go through this fetch-based client.
// =====================================================================

// Production API base. `VITE_API_URL` comes from .env / .env.production / CI env.
// Default is the live Cloudflare Worker — NEVER fall back to localhost, otherwise
// a build made without the env var (e.g. Vercel / GitHub Actions) would call
// http://localhost:8787 in production.
// Optional chaining keeps this module import-safe outside Vite (Node tests),
// where `import.meta.env` is undefined; in Vite builds Vite statically
// replaces `import.meta.env.VITE_API_URL` as before.
const API_URL: string =
  ((import.meta as any).env?.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') ||
  'https://avnideep-crm-api.ayurvedaavni.workers.dev';

const TOKEN_KEY = 'crm_auth_token';

let token: string | null = typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;

let onUnauthorized: (() => void) | null = null;

/** Called whenever any API request returns 401 (blocked/deleted user, expired JWT). */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

export function getToken(): string | null {
  return token;
}

/** Current signed-in role, decoded straight from the JWT (no network call).
 *  Used by UI + invoice engine to enforce admin-only features. */
export function getCurrentRole(): 'admin' | 'telecaller' | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
    if (!raw) return null;
    const p = raw.split('.')[1];
    if (!p) return null;
    const d = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')));
    if (d?.role === 'admin' || d?.role === 'telecaller') return d.role;
    return null;
  } catch { return null; }
}

export function setToken(t: string | null): void {
  token = t;
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  headers?: Record<string, string>;
}

async function request<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, headers = {} } = opts;
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...headers };
  if (auth && token) h.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // Never read authenticated CRM data from the browser HTTP cache — an
      // already-open tab must always hit the Worker and get the latest D1
      // state (the Worker also sends Cache-Control: private, no-store).
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Please check your internet connection.', 0);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    if (res.status === 401 && auth) {
      setToken(null);
      onUnauthorized?.();
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  // ---- auth ----
  login: (mobile: string, pin: string) =>
    request<{ token: string; user: any; profile: any }>('/api/auth/login', {
      method: 'POST',
      body: { mobile, pin },
      auth: false,
    }),
  me: () => request<{ user: any; profile: any }>('/api/auth/me'),
  register: (name: string, mobile: string, pin: string, role: string) =>
    request<{ ok: boolean; userId: string }>('/api/auth/register', {
      method: 'POST',
      body: { name, mobile, pin, role },
    }),
  listTeam: () => request<{ members: any[] }>('/api/auth/team').then((r) => r.members),
  setMember: (id: string, changes: { is_active?: boolean; role?: string; pin?: string; mobile?: string }) =>
    request<{ ok: boolean }>(`/api/auth/member/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: changes,
    }),
  deleteMember: (id: string, force = false) =>
    request<{ ok: boolean; unassignedLeads?: number }>(`/api/auth/member/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: { force },
    }),
  repairAssignments: () =>
    request<{ ok: boolean; repaired: number }>('/api/admin/repair-assignments', { method: 'POST' }),
  changePin: (currentPin: string, newPin: string) =>
    request<{ ok: boolean }>('/api/auth/change-pin', {
      method: 'POST',
      body: { currentPin, newPin },
    }),
  factoryReset: (pin: string) =>
    request<{ ok: boolean; deleted: number }>('/api/admin/factory-reset', {
      method: 'POST',
      body: { pin },
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: {} }),

  // ---- lead assignment (admin) ----
  assignLeads: (leadIds: number[], assignToId: string, assignToName: string, reassign?: boolean) =>
    request<{ ok: boolean; assigned: number; total: number }>('/api/leads/assign', {
      method: 'POST',
      body: { leadIds, assignToId, assignToName, reassign: reassign === true },
    }),

  // ---- sync ----
  pushRow: (table: string, row: Record<string, unknown>, conflictKey?: string) =>
    request<{ id: number | string | null }>('/api/sync/push', {
      method: 'POST',
      body: { table, row, conflictKey },
    }),
  deleteRow: (table: string, id: number) =>
    request<{ ok: boolean }>('/api/sync/delete', { method: 'POST', body: { table, id } }),
  deleteBulk: (table: string, ids: number[]) =>
    request<{ ok: boolean; deleted: number }>('/api/sync/delete-bulk', { method: 'POST', body: { table, ids } }),

  // SAFE Cleanup bucket delete (admin): ONLY Ring / Busy / Not Interested leads
  // are removed server-side (anything else is skipped). Timeline/call logs/
  // orders/commission history is never touched.
  cleanupLeads: (ids: number[]) =>
    request<{ ok: boolean; deleted: number; skipped: number; deletedIds: number[] }>('/api/leads/cleanup', { method: 'POST', body: { ids } }),
  pullAll: (tables: string[], opts?: { since?: string; deletedSince?: string }) => {
    let q = `/api/sync/pull?tables=${encodeURIComponent(tables.join(','))}`;
    if (opts?.since) q += `&since=${encodeURIComponent(opts.since)}`;
    if (opts?.deletedSince) q += `&deletedSince=${encodeURIComponent(opts.deletedSince)}`;
    return request<{ rows: Record<string, any[]>; deleted?: Record<string, any[]>; pulledAt?: string; epoch?: number }>(q);
  },
  countTable: (table: string) =>
    request<{ count: number }>(`/api/sync/count?table=${encodeURIComponent(table)}`),

  // ---- push notifications (callback reminders) ----
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ ok: boolean }>('/api/push/subscribe', { method: 'POST', body: sub }),
  pushUnsubscribe: (endpoint: string) =>
    request<{ ok: boolean }>('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }),
  pushReminderUpsert: (body: { leadId: number; customerId: number; customerName: string; product?: string; followupDate?: string; followupTime?: string; remindAt: string }) =>
    request<{ ok: boolean }>('/api/push/reminders', { method: 'POST', body }),
  pushReminderCancel: (leadId: number) =>
    request<{ ok: boolean }>(`/api/push/reminders?leadId=${leadId}`, { method: 'DELETE' }),
  pushReminderList: () =>
    request<{ reminders: { leadId: number; customerId: number; customerName: string; product?: string; followupDate?: string; followupTime?: string; remindAt: string }[] }>('/api/push/reminders', { method: 'GET' }),

  // ---- fast order-status sync (admin change reaches telecaller in ~2s) ----
  orderStatus: (since?: string) => {
    let q = '/api/orders/status';
    if (since) q += `?since=${encodeURIComponent(since)}`;
    return request<{ rows: Array<{ id: number; orderId: string; status: string; updatedAt: string; deliveredAt?: string; leadId?: number; customerId?: number }>; serverTime: string }>(q);
  },

  // ---- intake ----
  intakePending: () => request<{ data: any[] }>('/api/intake/pending'),

  // ---- settings + performance (commission) ----
  getSettings: () => request<{ settings: Record<string, string> }>('/api/settings'),
  setSetting: (key: string, value: string) =>
    request<{ ok: boolean }>('/api/settings', { method: 'PATCH', body: { key, value } }),
  getPerformance: () =>
    request<{ rate: number; members: any[] }>('/api/performance'),

  // ---- day-wise telecaller ACTIVITY (real-time admin performance) ----
  // Lightweight targeted aggregate — NOT a database sync. Polled by the
  // Performance page while visible; never touches the Lead Center / sync.
  performanceActivity: (opts: { from: string; to: string; memberId?: string }) => {
    let q = `/api/performance/activity?from=${encodeURIComponent(opts.from)}&to=${encodeURIComponent(opts.to)}`;
    if (opts.memberId) q += `&memberId=${encodeURIComponent(opts.memberId)}`;
    return request<{
      from: string;
      to: string;
      isDetail: boolean;
      members: Array<{
        telecallerId: string;
        telecallerName: string;
        mobile?: string;
        assigned: number;
        callAttempts: number;
        uniqueNumbers: number;
        statusTransitions: Record<string, number>;
        statusSnapshot: Record<string, number>;
        orders: { booked: number; confirmed: number; delivered: number; rto: number; cancelled: number; shipped: number };
      }>;
      recentActivity: Array<{
        kind: string;
        at: string;
        action: string;
        statusFrom?: string;
        statusTo?: string;
        notes?: string;
        agentName: string;
        telecallerId?: string;
        customerName: string;
        mobile?: string;
        leadId?: number;
      }>;
    }>(q);
  },
};
