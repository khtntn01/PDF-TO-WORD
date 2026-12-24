import { APP_INFO } from '../config/appInfo';
import type {
  AppUpdateCheckResult,
  GoogleSheetKeyRecord,
  GoogleSheetLicenseConfig,
  LicenseActivation,
  TrialStatus,
} from '../types';

const DEVICE_ID_STORAGE_KEY = 'bht_pdf2word_device_id_v1';
const LICENSE_STORAGE_KEY = 'bht_pdf2word_license_v1';
const TRIAL_STORAGE_KEY = 'bht_pdf2word_trial_v1';
const DAY_MS = 86_400_000;
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function signClientTrial(deviceId: string, firstRunAt: number, lastSeenAt: number): string {
  const raw = `BHT_T30|${deviceId}|${firstRunAt}|${lastSeenAt}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 3);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeTrialStatus(params: {
  deviceId: string;
  firstRunAt: number;
  lastSeenAt: number;
  nowMs?: number;
  tampered?: boolean;
  persistedInDesktop?: boolean;
  totalDays?: number;
}): TrialStatus {
  const totalDays = params.totalDays ?? APP_INFO.trialDays;
  const nowMs = params.nowMs ?? Date.now();
  const effectiveNow = Math.max(nowMs, params.lastSeenAt || nowMs);
  const elapsedMs = Math.max(0, effectiveNow - params.firstRunAt);
  const limitMs = totalDays * DAY_MS;
  const tampered = Boolean(params.tampered);

  const daysUsed = tampered ? totalDays : Math.floor(elapsedMs / DAY_MS);
  const isExpired = tampered || elapsedMs >= limitMs;
  const daysRemaining = isExpired ? 0 : Math.max(1, Math.ceil((limitMs - elapsedMs) / DAY_MS));

  return {
    deviceId: params.deviceId,
    firstRunAt: params.firstRunAt,
    lastSeenAt: effectiveNow,
    daysUsed,
    daysRemaining,
    totalDays,
    isExpired,
    tampered,
    persistedInDesktop: Boolean(params.persistedInDesktop),
  };
}

export function getOrCreateDeviceId(): string {
  const existing = safeStorageGet(DEVICE_ID_STORAGE_KEY);
  if (existing && existing.trim()) return existing.trim();

  let rand = '';
  for (let i = 0; i < 8; i++) {
    rand += KEY_ALPHABET[Math.floor(Math.random() * KEY_ALPHABET.length)];
  }
  const created = `BHT-PC-${rand}`;
  safeStorageSet(DEVICE_ID_STORAGE_KEY, created);
  return created;
}

export function loadLocalTrialAnchor(nowMs = Date.now()): {
  deviceId: string;
  firstRunAt: number;
  lastSeenAt: number;
  tampered: boolean;
} {
  const deviceId = getOrCreateDeviceId();
  const raw = safeStorageGet(TRIAL_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {
        deviceId?: string;
        firstRunAt?: number;
        lastSeenAt?: number;
        sig?: string;
      };
      if (
        parsed.firstRunAt &&
        parsed.lastSeenAt &&
        parsed.sig === signClientTrial(parsed.deviceId || deviceId, parsed.firstRunAt, parsed.lastSeenAt)
      ) {
        const nextLastSeen = Math.max(nowMs, parsed.lastSeenAt);
        if (nextLastSeen !== parsed.lastSeenAt) {
          saveLocalTrialAnchor(parsed.deviceId || deviceId, parsed.firstRunAt, nextLastSeen);
        }
        return {
          deviceId: parsed.deviceId || deviceId,
          firstRunAt: parsed.firstRunAt,
          lastSeenAt: nextLastSeen,
          tampered: false,
        };
      }
      return {
        deviceId,
        firstRunAt: nowMs - (APP_INFO.trialDays + 1) * DAY_MS,
        lastSeenAt: nowMs,
        tampered: true,
      };
    } catch {
      return {
        deviceId,
        firstRunAt: nowMs - (APP_INFO.trialDays + 1) * DAY_MS,
        lastSeenAt: nowMs,
        tampered: true,
      };
    }
  }

  saveLocalTrialAnchor(deviceId, nowMs, nowMs);
  return {
    deviceId,
    firstRunAt: nowMs,
    lastSeenAt: nowMs,
    tampered: false,
  };
}

export function saveLocalTrialAnchor(deviceId: string, firstRunAt: number, lastSeenAt: number): void {
  safeStorageSet(DEVICE_ID_STORAGE_KEY, deviceId);
  safeStorageSet(
    TRIAL_STORAGE_KEY,
    JSON.stringify({
      deviceId,
      firstRunAt,
      lastSeenAt,
      sig: signClientTrial(deviceId, firstRunAt, lastSeenAt),
    })
  );
}

export function loadLicenseConfig(): GoogleSheetLicenseConfig {
  return {
    sheetUrl: APP_INFO.defaultLicenseSheetUrl.trim(),
    updateUrl: APP_INFO.defaultUpdateManifestUrl.trim(),
    adminSecret: '',
  };
}

export function enforceLocalLicenseExpiry(
  license: LicenseActivation | null,
  now = new Date()
): LicenseActivation | null {
  if (!license) return null;
  if (license.status === 'active' && license.expiresAt && isDateExpired(license.expiresAt, now)) {
    return {
      ...license,
      status: 'expired',
      message: `Mã bản quyền đã hết hạn (${license.expiresAt}).`,
    };
  }
  return license;
}

export function loadSavedLicense(now = new Date()): LicenseActivation | null {
  const raw = safeStorageGet(LICENSE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LicenseActivation;
    const checked = enforceLocalLicenseExpiry(parsed, now);
    if (checked && parsed.status === 'active' && checked.status === 'expired') {
      safeStorageSet(LICENSE_STORAGE_KEY, JSON.stringify(checked));
    }
    return checked;
  } catch {
    return null;
  }
}

function isDesktopElectronHost(): boolean {
  return (
    typeof fetch !== 'undefined' &&
    typeof window !== 'undefined' &&
    window.location?.hostname === '127.0.0.1' &&
    typeof navigator !== 'undefined' &&
    /Electron/i.test(navigator.userAgent)
  );
}

export function saveLicenseActivation(license: LicenseActivation): void {
  safeStorageSet(LICENSE_STORAGE_KEY, JSON.stringify(license));
  if (isDesktopElectronHost()) {
    fetch('/__bht_api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ license }),
    }).catch(() => {});
  }
}

export function clearSavedLicense(): void {
  safeStorageRemove(LICENSE_STORAGE_KEY);
  if (isDesktopElectronHost()) {
    fetch('/__bht_api/license', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ license: null }),
    }).catch(() => {});
  }
}

/**
 * Synchronizes trial & license status with Windows Desktop Registry/disk anchors when running in Electron,
 * ensuring uninstalling and reinstalling the application cannot reset the 30-day trial window.
 */
export async function syncTrialAndLicenseWithHost(): Promise<{
  trial: TrialStatus;
  license: LicenseActivation | null;
}> {
  const localAnchor = loadLocalTrialAnchor();
  const localLicense = loadSavedLicense();

  if (isDesktopElectronHost()) {
    try {
      const res = await fetch('/__bht_api/trial-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstRunMs: localAnchor.tampered ? 0 : localAnchor.firstRunAt,
          lastSeenMs: localAnchor.lastSeenAt,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const host = (await res.json()) as {
          ok?: boolean;
          isDesktop?: boolean;
          deviceId?: string;
          firstRunMs?: number;
          lastSeenMs?: number;
          tampered?: boolean;
          license?: LicenseActivation | null;
        };
        if (host.ok && host.deviceId && host.firstRunMs && host.lastSeenMs) {
          saveLocalTrialAnchor(host.deviceId, host.firstRunMs, host.lastSeenMs);
          const rawLic = host.license || localLicense;
          const checkedLic = enforceLocalLicenseExpiry(rawLic);
          if (checkedLic) {
            safeStorageSet(LICENSE_STORAGE_KEY, JSON.stringify(checkedLic));
            if (rawLic && rawLic.status === 'active' && checkedLic.status === 'expired') {
              saveLicenseActivation(checkedLic);
            } else if (!host.license && localLicense && checkedLic.status === 'active') {
              // Sync local activated key up to host registry if needed
              saveLicenseActivation(checkedLic);
            }
          }
          return {
            trial: computeTrialStatus({
              deviceId: host.deviceId,
              firstRunAt: host.firstRunMs,
              lastSeenAt: host.lastSeenMs,
              tampered: Boolean(host.tampered || localAnchor.tampered),
              persistedInDesktop: Boolean(host.isDesktop),
            }),
            license: checkedLic,
          };
        }
      }
    } catch {
      // Static web server without Electron IPC endpoint -> stay with client anchor
    }
  }

  return {
    trial: computeTrialStatus({
      deviceId: localAnchor.deviceId,
      firstRunAt: localAnchor.firstRunAt,
      lastSeenAt: localAnchor.lastSeenAt,
      tampered: localAnchor.tampered,
      persistedInDesktop: false,
    }),
    license: localLicense,
  };
}

/**
 * Generates a readable activation key formatted as BHT-XXXX-XXXX-XXXX.
 */
export function generateLicenseKeyCode(prefix = 'BHT'): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'BHT';
  const group = () => {
    let g = '';
    for (let i = 0; i < 4; i++) {
      g += KEY_ALPHABET[Math.floor(Math.random() * KEY_ALPHABET.length)];
    }
    return g;
  };
  return `${cleanPrefix}-${group()}-${group()}-${group()}`;
}

export function generateLicenseBatch(params: {
  count: number;
  prefix?: string;
  tier: string;
  expiresAt: string;
  maxDevices: number;
  note: string;
}): GoogleSheetKeyRecord[] {
  const count = Math.min(200, Math.max(1, Math.round(params.count)));
  const seen = new Set<string>();
  const out: GoogleSheetKeyRecord[] = [];
  while (out.length < count) {
    const key = generateLicenseKeyCode(params.prefix || 'BHT');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      status: 'ACTIVE',
      tier: params.tier || 'PRO',
      expiresAt: params.expiresAt.trim() || 'Vĩnh viễn',
      maxDevices: Math.max(1, params.maxDevices || 1),
      usedDevices: [],
      note: params.note.trim(),
      activatedAt: '',
    });
  }
  return out;
}

export function buildKeysCsvContent(records: GoogleSheetKeyRecord[]): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = 'Key,TrangThai,GoiBanQuyen,NgayHetHan,SoMayToiDa,MayDaKichHoat,GhiChu,NgayKichHoat';
  const lines = records.map((r) =>
    [
      r.key,
      r.status,
      r.tier,
      r.expiresAt,
      r.maxDevices,
      r.usedDevices.join(';'),
      r.note,
      r.activatedAt,
    ]
      .map(esc)
      .join(',')
  );
  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}

export function isAppsScriptUrl(rawUrl: string): boolean {
  const u = rawUrl.trim();
  return /^https:\/\/script\.(?:google|googleusercontent)\.com\//i.test(u);
}

/**
 * Converts a standard Google Sheets share/edit URL or published link into a CSV export URL.
 */
export function normalizeGoogleSheetCsvUrl(rawUrl: string): string {
  const u = rawUrl.trim();
  if (!u) return '';
  if (isAppsScriptUrl(u)) return u;
  if (/[?&](?:format=csv|output=csv)\b/i.test(u) || /\.csv(?:$|\?)/i.test(u)) {
    return u;
  }
  const sheetMatch = u.match(/https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
  if (sheetMatch) {
    const id = sheetMatch[1];
    const gidMatch = u.match(/[?&#]gid=(\d+)/i);
    const gidQuery = gidMatch ? `&gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gidQuery}`;
  }
  return u;
}

export function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function normColHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function parseGoogleSheetKeyRecords(csvText: string): GoogleSheetKeyRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map(normColHeader);
  const findCol = (candidates: string[], fallback: number) => {
    const idx = headers.findIndex((h) => candidates.includes(h));
    return idx >= 0 ? idx : fallback;
  };

  const cKey = findCol(['key', 'makey', 'licensekey', 'ma'], 0);
  const cStatus = findCol(['trangthai', 'status', 'tinhtrang'], 1);
  const cTier = findCol(['goibanquyen', 'goi', 'tier', 'plan'], -1);
  const cDays = findCol(['songay0vinhvien', 'songay', 'days'], -1);
  const cExp = findCol(['ngayhethan', 'hethan', 'expiresat', 'expiry'], 3);
  const cMax = findCol(['somaytoida', 'somay', 'maxdevices', 'devices'], -1);
  const cUsed = findCol(
    ['mamayhwid', 'mamay', 'hwid', 'maydakichhoat', 'useddevices', 'deviceids', 'machineid'],
    5
  );
  const cOwner = findCol(['tenkhachhang', 'khachhang', 'ten', 'owner'], -1);
  const cNote = findCol(['ghichu', 'note'], 6);
  const cAct = findCol(['ngaykichhoat', 'activatedat'], 7);

  const records: GoogleSheetKeyRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const keyVal = (r[cKey] || '').trim().toUpperCase();
    if (!keyVal) continue;
    const rawUsed = cUsed >= 0 ? (r[cUsed] || '').trim() : '';
    const usedDevices = rawUsed
      ? rawUsed
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const parsedMax = cMax >= 0 ? parseInt((r[cMax] || '1').trim(), 10) : 1;
    const daysVal = cDays >= 0 ? parseInt((r[cDays] || '0').trim(), 10) : NaN;
    const tierVal =
      cTier >= 0 && (r[cTier] || '').trim()
        ? (r[cTier] || '').trim()
        : Number.isFinite(daysVal)
        ? daysVal === 0
          ? 'Vĩnh viễn'
          : `Gói ${daysVal} ngày`
        : 'PRO';
    const ownerVal = cOwner >= 0 ? (r[cOwner] || '').trim() : '';
    const noteVal = cNote >= 0 ? (r[cNote] || '').trim() : '';

    records.push({
      key: keyVal,
      status: (cStatus >= 0 ? r[cStatus] || 'ACTIVE' : 'ACTIVE').trim().toUpperCase(),
      tier: tierVal,
      expiresAt: (cExp >= 0 ? r[cExp] || 'Vĩnh viễn' : 'Vĩnh viễn').trim() || 'Vĩnh viễn',
      maxDevices: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 1,
      usedDevices,
      note: ownerVal || noteVal,
      activatedAt: cAct >= 0 ? (r[cAct] || '').trim() : '',
    });
  }
  return records;
}

export function isDateExpired(expiresAt: string, now = new Date()): boolean {
  const s = expiresAt.trim();
  if (!s || /vĩnh viễn|vinh vien|lifetime|forever|khong/i.test(s)) return false;

  let target: Date | null = null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (iso) {
    target = new Date(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      iso[4] !== undefined ? Number(iso[4]) : 23,
      iso[5] !== undefined ? Number(iso[5]) : 59,
      iso[6] !== undefined ? Number(iso[6]) : 59
    );
  } else {
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
    if (dmy) {
      target = new Date(
        Number(dmy[3]),
        Number(dmy[2]) - 1,
        Number(dmy[1]),
        dmy[4] !== undefined ? Number(dmy[4]) : 23,
        dmy[5] !== undefined ? Number(dmy[5]) : 59,
        dmy[6] !== undefined ? Number(dmy[6]) : 59
      );
    }
  }
  if (!target || Number.isNaN(target.getTime())) return false;
  return now.getTime() > target.getTime();
}

export function evaluateCsvRecordForDevice(
  record: GoogleSheetKeyRecord,
  deviceId: string,
  now = new Date()
): LicenseActivation {
  const nowIso = now.toLocaleString('vi-VN');
  if (/REVOKED|BIKHOA|KHOA|LOCKED|BLOCKED|DISABLED|HUY/.test(record.status)) {
    return {
      key: record.key,
      status: 'revoked',
      tier: record.tier,
      ownerName: record.note || undefined,
      expiresAt: record.expiresAt,
      maxDevices: record.maxDevices,
      activatedAt: record.activatedAt || nowIso,
      lastCheckedAt: nowIso,
      deviceId,
      source: 'sheet_csv',
      message: 'Mã bản quyền này đã bị thu hồi / khóa bởi tác giả.',
    };
  }

  if (isDateExpired(record.expiresAt, now) || /EXPIRED|HETHAN/.test(record.status)) {
    return {
      key: record.key,
      status: 'expired',
      tier: record.tier,
      ownerName: record.note || undefined,
      expiresAt: record.expiresAt,
      maxDevices: record.maxDevices,
      activatedAt: record.activatedAt || nowIso,
      lastCheckedAt: nowIso,
      deviceId,
      source: 'sheet_csv',
      message: `Mã bản quyền đã hết hạn (${record.expiresAt}).`,
    };
  }

  const alreadyBound = record.usedDevices.includes(deviceId);
  if (!alreadyBound && record.usedDevices.length >= record.maxDevices) {
    return {
      key: record.key,
      status: 'invalid',
      tier: record.tier,
      ownerName: record.note || undefined,
      expiresAt: record.expiresAt,
      maxDevices: record.maxDevices,
      activatedAt: record.activatedAt || nowIso,
      lastCheckedAt: nowIso,
      deviceId,
      source: 'sheet_csv',
      message: `Mã đã đạt giới hạn thiết bị (${record.usedDevices.length}/${record.maxDevices} máy).`,
    };
  }

  return {
    key: record.key,
    status: 'active',
    tier: record.tier || 'PRO',
    ownerName: record.note || undefined,
    expiresAt: record.expiresAt || 'Vĩnh viễn',
    maxDevices: record.maxDevices,
    activatedAt: record.activatedAt || nowIso,
    lastCheckedAt: nowIso,
    deviceId,
    source: 'sheet_csv',
    message: `Kích hoạt bản quyền thành công (${record.tier}).`,
  };
}

async function postAppsScriptJson<T>(
  scriptUrl: string,
  payload: Record<string, unknown>
): Promise<T> {
  const res = await fetch(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Máy chủ kiểm tra bản quyền trả về lỗi HTTP ${res.status}.`);
  }
  return (await res.json()) as T;
}

export async function activateLicenseWithGoogleSheet(params: {
  key: string;
  sheetUrl?: string;
  deviceId: string;
}): Promise<LicenseActivation> {
  const cleanKey = params.key.trim().toUpperCase();
  const url = (params.sheetUrl ?? APP_INFO.defaultLicenseSheetUrl).trim();
  if (!cleanKey) {
    throw new Error('Vui lòng nhập mã Key kích hoạt bản quyền.');
  }
  if (!url) {
    throw new Error(
      `Hệ thống kích hoạt bản quyền trực tuyến chưa được kết nối. Vui lòng liên hệ tác giả ${APP_INFO.author} để được cấp Key hoặc hỗ trợ kích hoạt.`
    );
  }

  const nowIso = new Date().toLocaleString('vi-VN');

  if (isAppsScriptUrl(url)) {
    const data = await postAppsScriptJson<{
      ok?: boolean;
      status?: string;
      tier?: string;
      ownerName?: string;
      expiresAt?: string;
      maxDevices?: number;
      message?: string;
    }>(url, {
      action: 'activate',
      key: cleanKey,
      deviceId: params.deviceId,
      appVersion: APP_INFO.version,
    });

    const normalizedStatus =
      data.ok || data.status === 'active'
        ? 'active'
        : data.status === 'expired'
        ? 'expired'
        : data.status === 'revoked'
        ? 'revoked'
        : 'invalid';

    const activation: LicenseActivation = {
      key: cleanKey,
      status: normalizedStatus,
      tier: data.tier || 'PRO',
      ownerName: data.ownerName,
      expiresAt: data.expiresAt || 'Vĩnh viễn',
      maxDevices: data.maxDevices ?? 1,
      activatedAt: nowIso,
      lastCheckedAt: nowIso,
      deviceId: params.deviceId,
      source: 'apps_script',
      message:
        data.message ||
        (normalizedStatus === 'active'
          ? 'Đã kích hoạt bản quyền thành công.'
          : 'Mã Key không hợp lệ.'),
    };
    if (normalizedStatus === 'active') {
      saveLicenseActivation(activation);
    }
    return activation;
  }

  const csvUrl = normalizeGoogleSheetCsvUrl(url);
  const res = await fetch(csvUrl, { cache: 'no-store', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Không kiểm tra được bản quyền trực tuyến (HTTP ${res.status}).`);
  }
  const csvText = await res.text();
  const records = parseGoogleSheetKeyRecords(csvText);
  const matched = records.find((r) => r.key === cleanKey);
  if (!matched) {
    return {
      key: cleanKey,
      status: 'invalid',
      tier: '-',
      activatedAt: '',
      lastCheckedAt: nowIso,
      deviceId: params.deviceId,
      source: 'sheet_csv',
      message: `Mã Key không tồn tại trên hệ thống bản quyền của tác giả ${APP_INFO.author}.`,
    };
  }
  const evaluated = evaluateCsvRecordForDevice(matched, params.deviceId);
  if (evaluated.status === 'active') {
    saveLicenseActivation(evaluated);
  }
  return evaluated;
}

/**
 * Re-verifies a saved license against Google Apps Script on startup so keys
 * that expired or were revoked (BiKhoa / HetHan) on Google Sheet are updated immediately.
 * If offline, keeps the local expiry-checked license without blocking.
 */
export async function verifySavedLicenseOnline(
  license: LicenseActivation,
  deviceId: string,
  sheetUrl?: string
): Promise<LicenseActivation> {
  const checkedLocal = enforceLocalLicenseExpiry(license) || license;
  const url = (sheetUrl ?? APP_INFO.defaultLicenseSheetUrl).trim();
  if (!url || !isAppsScriptUrl(url) || !checkedLocal.key) {
    return checkedLocal;
  }

  try {
    const data = await postAppsScriptJson<{
      ok?: boolean;
      status?: string;
      tier?: string;
      ownerName?: string;
      expiresAt?: string;
      maxDevices?: number;
      message?: string;
    }>(url, {
      action: 'verify',
      key: checkedLocal.key,
      deviceId,
      appVersion: APP_INFO.version,
    });

    const rawStatus = (data.status || (data.ok ? 'active' : 'invalid')).toLowerCase();
    const status: LicenseActivation['status'] =
      rawStatus === 'active'
        ? 'active'
        : rawStatus === 'expired'
        ? 'expired'
        : rawStatus === 'revoked'
        ? 'revoked'
        : 'invalid';

    const updated: LicenseActivation = enforceLocalLicenseExpiry({
      ...checkedLocal,
      status,
      tier: data.tier || checkedLocal.tier,
      ownerName: data.ownerName ?? checkedLocal.ownerName,
      expiresAt: data.expiresAt || checkedLocal.expiresAt,
      maxDevices: data.maxDevices ?? checkedLocal.maxDevices,
      lastCheckedAt: new Date().toLocaleString('vi-VN'),
      message: data.message || checkedLocal.message,
    })!;
    saveLicenseActivation(updated);
    return updated;
  } catch {
    return checkedLocal;
  }
}

export function compareSemver(a: string, b: string): number {
  const norm = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = norm(a);
  const pb = norm(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export async function checkForAppUpdate(
  cfg?: GoogleSheetLicenseConfig
): Promise<AppUpdateCheckResult> {
  const checkedAt = new Date().toLocaleTimeString('vi-VN');
  const currentVersion = APP_INFO.version;
  const effectiveCfg = cfg ?? loadLicenseConfig();
  const targetUrl =
    effectiveCfg.updateUrl.trim() ||
    (isAppsScriptUrl(effectiveCfg.sheetUrl) ? effectiveCfg.sheetUrl.trim() : '');

  if (targetUrl) {
    const reqUrl = isAppsScriptUrl(targetUrl)
      ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}action=version&current=${encodeURIComponent(
          currentVersion
        )}`
      : targetUrl;

    const res = await fetch(reqUrl, { cache: 'no-store', redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`Không kiểm tra được bản cập nhật (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      latestVersion?: string;
      version?: string;
      downloadUrl?: string;
      releaseNotes?: string;
    };
    const latestVersion = (data.latestVersion || data.version || currentVersion).replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

    return {
      currentVersion,
      latestVersion,
      hasUpdate,
      downloadUrl: data.downloadUrl,
      releaseNotes: data.releaseNotes,
      checkedAt,
      message: hasUpdate
        ? `Đã có phiên bản mới v${latestVersion}! (Đang dùng v${currentVersion})`
        : `✅ Bạn đang sử dụng phiên bản mới nhất (v${currentVersion}).`,
    };
  }

  // Fallback directly to the official GitHub Releases API for this app
  const ghUrl = `https://api.github.com/repos/${APP_INFO.githubRepo}/releases/latest`;
  const ghRes = await fetch(ghUrl, { cache: 'no-store', redirect: 'follow' });
  if (!ghRes.ok) {
    throw new Error(`Không kết nối được máy chủ cập nhật (HTTP ${ghRes.status}).`);
  }
  const ghData = (await ghRes.json()) as {
    tag_name?: string;
    html_url?: string;
    body?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };
  const latestVersion = (ghData.tag_name || currentVersion).replace(/^v/i, '');
  const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
  const setupAsset = ghData.assets?.find((a) => /Setup.*\.exe$/i.test(a.name || ''))?.browser_download_url;

  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    downloadUrl: setupAsset || ghData.html_url || `https://github.com/${APP_INFO.githubRepo}/releases`,
    releaseNotes: ghData.body?.slice(0, 220),
    checkedAt,
    message: hasUpdate
      ? `Đã có phiên bản mới v${latestVersion}! (Đang dùng v${currentVersion})`
      : `✅ Bạn đang sử dụng phiên bản mới nhất (v${currentVersion}).`,
  };
}
