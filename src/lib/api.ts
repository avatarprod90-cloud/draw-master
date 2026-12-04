import type { Draw, DrawStatus, UserRole } from '../types.ts';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'DRAWMASTER');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, credentials: 'same-origin', headers });
  if (!res.ok) {
    let message =
      res.status === 502 || res.status === 503
        ? 'Backend service or PostgreSQL database is warming up. Please retry.'
        : `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export async function downloadFile(url: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'DRAWMASTER');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const res = await fetch(url, { credentials: 'same-origin', headers });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, message);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i)?.[1] || fallbackFilename;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = match;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

export const api = {
  get: <T>(url: string) => request<T>(url, { method: 'GET' }),
  post: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'POST',
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    }),
  patch: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  upload: <T>(url: string, formData: FormData) =>
    request<T>(url, {
      method: 'POST',
      body: formData,
    }),
};

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function toInputDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function getCountdown(targetIso: string | null | undefined, nowMs: number) {
  if (!targetIso) {
    return { days: '00', hours: '00', minutes: '00', seconds: '00', expired: false };
  }
  const diff = Math.max(0, Date.parse(targetIso) - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
    expired: diff === 0,
  };
}

export function normalizeWeekdays(days?: number[]): number[] {
  const valid = (days ?? [])
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  const uniq = Array.from(new Set(valid)).sort((a, b) => a - b);
  return uniq.length > 0 ? uniq : [...ALL_WEEKDAYS];
}

export function formatWeekdaysLabel(days?: number[]): string {
  const uniq = normalizeWeekdays(days);
  if (uniq.length === 7) return 'Every Day';
  if (uniq.length === 5 && uniq[0] === 1 && uniq[4] === 5) return 'Mon – Fri';
  if (uniq.length === 2 && uniq[0] === 6 && uniq[1] === 7) return 'Weekends (Sat–Sun)';
  if (uniq.length === 3 && uniq[0] === 3 && uniq[1] === 6 && uniq[2] === 7) {
    return 'Match Days (Wed, Sat, Sun)';
  }
  return uniq.map((d) => WEEKDAY_NAMES[d - 1]).join(', ');
}

export function formatDrawDateDisplay(
  drawDate: string,
  mode?: string,
  weekdays?: number[]
): string {
  return mode === 'every_day' ? formatWeekdaysLabel(weekdays) : formatDate(drawDate);
}

function utcWeekday(ms: number): number {
  const day = new Date(ms).getUTCDay();
  return day === 0 ? 7 : day;
}

export function getNextDrawIso(draw: Draw | null | undefined, nowMs: number): string | null {
  if (!draw) return null;
  if (draw.drawScheduleMode !== 'every_day') return draw.drawDate;
  const startMs = Date.parse(draw.startDate);
  const closeMs = Date.parse(draw.closeDate);
  if (Number.isNaN(startMs) || Number.isNaN(closeMs)) return draw.drawDate;
  const allowed = normalizeWeekdays(draw.drawWeekdays);
  const base = new Date(Math.max(nowMs, startMs));
  let candidate = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 18, 0, 0, 0);
  if (candidate <= nowMs) candidate += 86400000;
  for (let i = 0; i < 8 && !allowed.includes(utcWeekday(candidate)); i += 1) {
    candidate += 86400000;
  }
  return candidate > closeMs ? draw.closeDate : new Date(candidate).toISOString();
}

export function addMonthsFormatted(dateStr: string, months: number): string {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return '—';
  const isLastDay =
    d.getUTCDate() === new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const totalMonths = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(totalMonths / 12);
  const m = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = isLastDay ? lastDay : Math.min(d.getUTCDate(), lastDay);
  return new Date(Date.UTC(y, m, day)).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  sadmin: 'SAdmin',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
  customer: 'Customer',
};

export function isAdminRole(role?: UserRole | null): boolean {
  return role === 'sadmin' || role === 'admin';
}

export function canEditRole(role?: UserRole | null): boolean {
  return role === 'sadmin' || role === 'admin' || role === 'editor';
}

export const STATUS_BADGES: Record<DrawStatus, { label: string; className: string }> = {
  draft: {
    label: 'Draft',
    className: 'bg-slate-800/80 text-slate-300 border border-slate-600/50',
  },
  upcoming: {
    label: 'Upcoming',
    className: 'bg-indigo-950/90 text-indigo-300 border border-indigo-500/40',
  },
  active: {
    label: 'Active',
    className: 'bg-sky-950/90 text-sky-300 border border-sky-500/45',
  },
  paused: {
    label: 'Paused',
    className: 'bg-amber-950/90 text-amber-300 border border-amber-500/45',
  },
  completed: {
    label: 'Completed',
    className: 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/45',
  },
  archived: {
    label: 'Archived',
    className: 'bg-purple-950/90 text-purple-300 border border-purple-500/40',
  },
};

const DASHBOARD_BILLBOARD_BY_CODE: Record<string, string> = {
  'BL-DLD-001': '/assets/aistudio/ChatGPT_Image_Dec_4__2026__01_12_10_PM_2df07b98.webp',
  'BL-MDC-002': '/assets/aistudio/9e603592-9c06-41bb-99f9-728390fb3fc8_ecbeeb8e.png',
  'BL-DPD-003': '/assets/aistudio/1fed97df-b99e-4e7f-860e-8a68df72864c_086bb2f0.png',
  'BL-HHS-004': '/assets/aistudio/41050c8b-19ed-4afb-8db2-5aad364834ee_ff0cbd77.png',
  'BL-RPC-005': '/assets/aistudio/7a8b7444-86b1-4d13-89ea-8f16b22b63a9_fc47d472.png',
  'BL-WEC-006': '/assets/aistudio/82e4de77-2f97-48a2-a0e9-7613934329b8_06b432ea.png',
  'BL-LCP-007': '/assets/aistudio/6ce24d45-42dd-4a1d-8e1a-ac967118f19e_22fb4173.png',
  'BL-FF-008': '/assets/aistudio/2c0ae774-621e-45ab-9057-220b4d49fb6d_76a6326f.png',
  'BL-LR-009': '/assets/aistudio/7f954c73-f4f6-422f-844b-06cd294ec7f6_0a702960.png',
};

const DASHBOARD_BILLBOARD_BY_TITLE: Record<string, string> = {
  'daily lucky draw': '/assets/aistudio/ChatGPT_Image_Dec_4__2026__01_12_10_PM_2df07b98.webp',
  'match day challenge': '/assets/aistudio/9e603592-9c06-41bb-99f9-728390fb3fc8_ecbeeb8e.png',
  'double points day': '/assets/aistudio/1fed97df-b99e-4e7f-860e-8a68df72864c_086bb2f0.png',
  'happy hour specials': '/assets/aistudio/41050c8b-19ed-4afb-8db2-5aad364834ee_ff0cbd77.png',
  'the regular punters club': '/assets/aistudio/7a8b7444-86b1-4d13-89ea-8f16b22b63a9_fc47d472.png',
  'weekend challenge': '/assets/aistudio/82e4de77-2f97-48a2-a0e9-7613934329b8_06b432ea.png',
  'lucky customer': '/assets/aistudio/6ce24d45-42dd-4a1d-8e1a-ac967118f19e_22fb4173.png',
  'football fever': '/assets/aistudio/2c0ae774-621e-45ab-9057-220b4d49fb6d_76a6326f.png',
  'loyalty rewards': '/assets/aistudio/7f954c73-f4f6-422f-844b-06cd294ec7f6_0a702960.png',
};

export function getDashboardBillboardUrl(draw: Pick<Draw, 'campaignCode' | 'title'>): string | null {
  const byCode = DASHBOARD_BILLBOARD_BY_CODE[draw.campaignCode.trim().toUpperCase()];
  if (byCode) return byCode;
  return DASHBOARD_BILLBOARD_BY_TITLE[draw.title.trim().toLowerCase()] ?? null;
}

