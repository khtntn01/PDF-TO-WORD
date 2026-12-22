import { APP_INFO } from '../config/appInfo';
import type {
  AppUpdateCheckResult,
  GoogleSheetKeyRecord,
  GoogleSheetLicenseConfig,
  LicenseActivation,
} from '../types';

const DEVICE_ID_STORAGE_KEY = 'bht_pdf2word_device_id_v1';
const LICENSE_STORAGE_KEY = 'bht_pdf2word_license_v1';
const LICENSE_CONFIG_STORAGE_KEY = 'bht_pdf2word_license_cfg_v1';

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

export function loadLicenseConfig(): GoogleSheetLicenseConfig {
  const raw = safeStorageGet(LICENSE_CONFIG_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<GoogleSheetLicenseConfig>;
      return {
        sheetUrl: (parsed.sheetUrl ?? APP_INFO.defaultLicenseSheetUrl).trim(),
        updateUrl: (parsed.updateUrl ?? APP_INFO.defaultUpdateManifestUrl).trim(),
        adminSecret: parsed.adminSecret ?? '',
      };
    } catch {
      // fall through to defaults
    }
  }
  return {
    sheetUrl: APP_INFO.defaultLicenseSheetUrl,
    updateUrl: APP_INFO.defaultUpdateManifestUrl,
    adminSecret: '',
  };
}

export function saveLicenseConfig(cfg: GoogleSheetLicenseConfig): void {
  safeStorageSet(LICENSE_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
}

export function loadSavedLicense(): LicenseActivation | null {
  const raw = safeStorageGet(LICENSE_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LicenseActivation;
  } catch {
    return null;
  }
}

export function saveLicenseActivation(license: LicenseActivation): void {
  safeStorageSet(LICENSE_STORAGE_KEY, JSON.stringify(license));
}

export function clearSavedLicense(): void {
  safeStorageRemove(LICENSE_STORAGE_KEY);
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
  const cTier = findCol(['goibanquyen', 'goi', 'tier', 'plan'], 2);
  const cExp = findCol(['ngayhethan', 'hethan', 'expiresat', 'expiry'], 3);
  const cMax = findCol(['somaytoida', 'somay', 'maxdevices', 'devices'], 4);
  const cUsed = findCol(['maydakichhoat', 'useddevices', 'deviceids', 'machineid'], 5);
  const cNote = findCol(['ghichu', 'note', 'ten', 'owner'], 6);
  const cAct = findCol(['ngaykichhoat', 'activatedat'], 7);

  const records: GoogleSheetKeyRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const keyVal = (r[cKey] || '').trim().toUpperCase();
    if (!keyVal) continue;
    const rawUsed = (r[cUsed] || '').trim();
    const usedDevices = rawUsed
      ? rawUsed
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const parsedMax = parseInt((r[cMax] || '1').trim(), 10);

    records.push({
      key: keyVal,
      status: (r[cStatus] || 'ACTIVE').trim().toUpperCase(),
      tier: (r[cTier] || 'PRO').trim() || 'PRO',
      expiresAt: (r[cExp] || 'Vĩnh viễn').trim() || 'Vĩnh viễn',
      maxDevices: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 1,
      usedDevices,
      note: (r[cNote] || '').trim(),
      activatedAt: (r[cAct] || '').trim(),
    });
  }
  return records;
}

export function isDateExpired(expiresAt: string, now = new Date()): boolean {
  const s = expiresAt.trim();
  if (!s || /vĩnh viễn|vinh vien|lifetime|forever|khong/i.test(s)) return false;

  // Support YYYY-MM-DD and DD/MM/YYYY
  let target: Date | null = null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    target = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 23, 59, 59);
  } else {
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) {
      target = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 23, 59, 59);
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
  if (/REVOKED|KHOA|LOCKED|BLOCKED|DISABLED|HUY/.test(record.status)) {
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
      message: 'Mã bản quyền này đã bị thu hồi / khóa trên Google Sheet.',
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
  // text/plain avoids CORS preflight OPTIONS against Google Apps Script Web Apps
  const res = await fetch(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Google Apps Script trả về HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function activateLicenseWithGoogleSheet(params: {
  key: string;
  sheetUrl: string;
  deviceId: string;
}): Promise<LicenseActivation> {
  const cleanKey = params.key.trim().toUpperCase();
  const url = params.sheetUrl.trim();
  if (!cleanKey) {
    throw new Error('Vui lòng nhập mã Key kích hoạt bản quyền.');
  }
  if (!url) {
    throw new Error(
      'Chưa cấu hình URL Google Apps Script hoặc Google Sheet CSV trong mục Quản lý Key.'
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
          ? 'Đã kích hoạt bản quyền qua Google Sheet Apps Script.'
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
    throw new Error(
      `Không đọc được Google Sheet (HTTP ${res.status}). Hãy đảm bảo Sheet đã bật Chia sẻ công khai (Bất kỳ ai có đường liên kết đều xem được) hoặc Xuất bản lên web dạng CSV.`
    );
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
      message: 'Không tìm thấy mã Key này trong Google Sheet.',
    };
  }
  const evaluated = evaluateCsvRecordForDevice(matched, params.deviceId);
  if (evaluated.status === 'active') {
    saveLicenseActivation(evaluated);
  }
  return evaluated;
}

export async function fetchKeysFromGoogleSheet(
  sheetUrl: string,
  adminSecret = ''
): Promise<GoogleSheetKeyRecord[]> {
  const url = sheetUrl.trim();
  if (!url) {
    throw new Error('Hãy dán URL Google Apps Script hoặc link Google Sheet trước.');
  }

  if (isAppsScriptUrl(url)) {
    const query = new URLSearchParams({
      action: 'listKeys',
      adminSecret,
    });
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}${query.toString()}`, {
      cache: 'no-store',
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`Không tải được danh sách Key (HTTP ${res.status})`);
    }
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      keys?: Array<Partial<GoogleSheetKeyRecord>>;
    };
    if (json.ok === false) {
      throw new Error(json.error || 'Sai mật khẩu quản trị hoặc lỗi Google Apps Script.');
    }
    return (json.keys || []).map((k) => ({
      key: String(k.key || '').toUpperCase(),
      status: String(k.status || 'ACTIVE').toUpperCase(),
      tier: String(k.tier || 'PRO'),
      expiresAt: String(k.expiresAt || 'Vĩnh viễn'),
      maxDevices: Number(k.maxDevices) || 1,
      usedDevices: Array.isArray(k.usedDevices)
        ? k.usedDevices.map(String)
        : typeof k.usedDevices === 'string'
        ? String(k.usedDevices)
            .split(/[;,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
      note: String(k.note || ''),
      activatedAt: String(k.activatedAt || ''),
    }));
  }

  const csvUrl = normalizeGoogleSheetCsvUrl(url);
  const res = await fetch(csvUrl, { cache: 'no-store', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Không đọc được Google Sheet CSV (HTTP ${res.status})`);
  }
  return parseGoogleSheetKeyRecords(await res.text());
}

export async function createKeysInGoogleSheet(params: {
  scriptUrl: string;
  adminSecret: string;
  records: GoogleSheetKeyRecord[];
}): Promise<{ ok: boolean; addedCount: number; message: string }> {
  const url = params.scriptUrl.trim();
  if (!isAppsScriptUrl(url)) {
    throw new Error(
      'Để ghi trực tiếp Key lên Google Sheet cần dùng URL Web App của Google Apps Script (/exec). Bạn vẫn có thể tạo Key và tải file CSV để nhập vào Google Sheet.'
    );
  }
  const data = await postAppsScriptJson<{
    ok?: boolean;
    addedCount?: number;
    error?: string;
    message?: string;
  }>(url, {
    action: 'createKeys',
    adminSecret: params.adminSecret,
    records: params.records,
  });
  if (!data.ok) {
    throw new Error(data.error || data.message || 'Không ghi được Key lên Google Sheet.');
  }
  return {
    ok: true,
    addedCount: data.addedCount ?? params.records.length,
    message: data.message || `Đã tạo & ghi ${params.records.length} Key lên Google Sheet.`,
  };
}

export async function updateKeyStatusInGoogleSheet(params: {
  scriptUrl: string;
  adminSecret: string;
  key: string;
  status: 'ACTIVE' | 'REVOKED';
}): Promise<void> {
  if (!isAppsScriptUrl(params.scriptUrl)) {
    throw new Error('Cần URL Google Apps Script (/exec) để khóa/mở khóa Key từ xa.');
  }
  const data = await postAppsScriptJson<{ ok?: boolean; error?: string }>(params.scriptUrl, {
    action: 'updateKeyStatus',
    adminSecret: params.adminSecret,
    key: params.key,
    status: params.status,
  });
  if (!data.ok) {
    throw new Error(data.error || 'Không cập nhật được trạng thái Key.');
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
  cfg: GoogleSheetLicenseConfig
): Promise<AppUpdateCheckResult> {
  const checkedAt = new Date().toLocaleTimeString('vi-VN');
  const currentVersion = APP_INFO.version;
  const targetUrl = cfg.updateUrl.trim() || (isAppsScriptUrl(cfg.sheetUrl) ? cfg.sheetUrl.trim() : '');

  if (!targetUrl) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      checkedAt,
      message: `Bạn đang dùng phiên bản v${currentVersion} (${APP_INFO.releaseDate}). Hãy dán URL kiểm tra cập nhật hoặc Google Apps Script ở mục Quản lý Key để kiểm tra trực tuyến.`,
    };
  }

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
      : `Bạn đang dùng phiên bản mới nhất (v${currentVersion}).`,
  };
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `/**
 * Google Apps Script — Quản lý Bản quyền & Cập nhật cho BHT pdf to word
 * Cách cài đặt (1 phút):
 * 1. Tạo 1 Google Sheet mới -> menu Tiện ích mở rộng -> Apps Script.
 * 2. Dán toàn bộ mã này thay thế nội dung cũ và nhấn Lưu (Ctrl+S).
 * 3. Tải lại Google Sheet để thấy menu "🔑 BHT License Manager" -> bấm "Khởi tạo Sheet chuẩn".
 * 4. Trong Apps Script: Triển khai (Deploy) -> Tệp triển khai mới -> Ứng dụng web:
 *    - Thực thi với tư cách: Tôi (Me)
 *    - Ai có quyền truy cập: Bất kỳ ai (Anyone)
 * 5. Copy URL Web App (/exec) dán vào phần mềm BHT pdf to word -> Mời ly cafe -> Quản lý Key Google Sheet.
 */

const SHEET_KEYS = 'Keys';
const SHEET_CONFIG = 'Config';
const ADMIN_SECRET = ''; // Tùy chọn đặt mật khẩu quản trị riêng (hoặc để trống nếu chỉ dùng trong Sheet)

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔑 BHT License Manager')
    .addItem('1. Khởi tạo Sheet Keys & Config chuẩn', 'initLicenseSheets')
    .addItem('2. Tạo 10 Key PRO (Vĩnh viễn)', 'menuCreate10ProKeys')
    .addItem('3. Tạo 5 Key PRO (1 năm / 2 máy)', 'menuCreate5YearlyKeys')
    .addToUi();
}

function initLicenseSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let keySheet = ss.getSheetByName(SHEET_KEYS);
  if (!keySheet) {
    keySheet = ss.insertSheet(SHEET_KEYS);
    keySheet.appendRow(['Key', 'TrangThai', 'GoiBanQuyen', 'NgayHetHan', 'SoMayToiDa', 'MayDaKichHoat', 'GhiChu', 'NgayKichHoat']);
    keySheet.setFrozenRows(1);
  }
  let cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  if (!cfgSheet) {
    cfgSheet = ss.insertSheet(SHEET_CONFIG);
    cfgSheet.appendRow(['ThongSo', 'GiaTri']);
    cfgSheet.appendRow(['latestVersion', '3.0.0']);
    cfgSheet.appendRow(['downloadUrl', '']);
    cfgSheet.appendRow(['releaseNotes', 'BHT pdf to word v3.0.0 - Ổn định & Giữ bố cục Word']);
  }
  SpreadsheetApp.getUi().alert('Đã khởi tạo xong 2 sheet Keys và Config!');
}

function randomKeyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return 'BHT-' + seg() + '-' + seg() + '-' + seg();
}

function menuCreate10ProKeys() {
  createBatchKeysInSheet(10, 'PRO', 'Vĩnh viễn', 2, 'Tạo từ Google Sheet');
}

function menuCreate5YearlyKeys() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  const exp = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  createBatchKeysInSheet(5, 'PRO-1Y', exp, 2, 'Hạn 1 năm');
}

function createBatchKeysInSheet(count, tier, expiresAt, maxDevices, note) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) return initLicenseSheets();
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push([randomKeyCode(), 'ACTIVE', tier, expiresAt, maxDevices, '', note, '']);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 8).setValues(rows);
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function readConfigMap() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_CONFIG);
  const map = { latestVersion: '3.0.0', downloadUrl: '', releaseNotes: '' };
  if (!sh) return map;
  const values = sh.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (values[i][0]) map[String(values[i][0]).trim()] = String(values[i][1] || '').trim();
  }
  return map;
}

function checkAdmin(secret) {
  return !ADMIN_SECRET || secret === ADMIN_SECRET;
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'version';
  if (action === 'version') {
    return jsonOut({ ok: true, ...readConfigMap() });
  }
  if (action === 'listKeys') {
    if (!checkAdmin((e && e.parameter && e.parameter.adminSecret) || '')) {
      return jsonOut({ ok: false, error: 'Sai Admin Secret' });
    }
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KEYS);
    if (!sh) return jsonOut({ ok: true, keys: [] });
    const rows = sh.getDataRange().getValues();
    const keys = rows.slice(1).filter(r => r[0]).map(r => ({
      key: String(r[0]).trim(),
      status: String(r[1] || 'ACTIVE').trim(),
      tier: String(r[2] || 'PRO').trim(),
      expiresAt: String(r[3] || 'Vĩnh viễn').trim(),
      maxDevices: Number(r[4]) || 1,
      usedDevices: String(r[5] || '').split(';').filter(Boolean),
      note: String(r[6] || ''),
      activatedAt: String(r[7] || ''),
    }));
    return jsonOut({ ok: true, keys });
  }
  return jsonOut({ ok: true, service: 'BHT pdf to word License API' });
}

function doPost(e) {
  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  const action = payload.action || '';
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) return jsonOut({ ok: false, status: 'invalid', message: 'Chưa khởi tạo sheet Keys' });

  if (action === 'createKeys') {
    if (!checkAdmin(payload.adminSecret || '')) {
      return jsonOut({ ok: false, error: 'Sai Admin Secret' });
    }
    const recs = payload.records || [];
    const rows = recs.map(r => [r.key, r.status || 'ACTIVE', r.tier || 'PRO', r.expiresAt || 'Vĩnh viễn', Number(r.maxDevices) || 1, '', r.note || '', '']);
    if (rows.length > 0) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 8).setValues(rows);
    return jsonOut({ ok: true, addedCount: rows.length });
  }

  if (action === 'updateKeyStatus') {
    if (!checkAdmin(payload.adminSecret || '')) {
      return jsonOut({ ok: false, error: 'Sai Admin Secret' });
    }
    const target = String(payload.key || '').trim().toUpperCase();
    const rows = sh.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim().toUpperCase() === target) {
        sh.getRange(i + 1, 2).setValue(payload.status || 'REVOKED');
        return jsonOut({ ok: true });
      }
    }
    return jsonOut({ ok: false, error: 'Không tìm thấy Key' });
  }

  if (action === 'activate') {
    const key = String(payload.key || '').trim().toUpperCase();
    const deviceId = String(payload.deviceId || '').trim();
    const rows = sh.getDataRange().getValues();
    const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim().toUpperCase() !== key) continue;
      const status = String(rows[i][1] || 'ACTIVE').trim().toUpperCase();
      const tier = String(rows[i][2] || 'PRO').trim();
      const expiresAt = String(rows[i][3] || 'Vĩnh viễn').trim();
      const maxDev = Math.max(1, Number(rows[i][4]) || 1);
      const used = String(rows[i][5] || '').split(';').map(s => s.trim()).filter(Boolean);
      const note = String(rows[i][6] || '');

      if (status === 'REVOKED' || status === 'KHOA') {
        return jsonOut({ ok: false, status: 'revoked', tier, expiresAt, message: 'Mã bản quyền đã bị khóa.' });
      }
      if (/^\\d{4}-\\d{2}-\\d{2}$/.test(expiresAt) && new Date(expiresAt + 'T23:59:59') < new Date()) {
        return jsonOut({ ok: false, status: 'expired', tier, expiresAt, message: 'Mã bản quyền đã hết hạn: ' + expiresAt });
      }
      if (deviceId && !used.includes(deviceId)) {
        if (used.length >= maxDev) {
          return jsonOut({ ok: false, status: 'invalid', tier, maxDevices: maxDev, message: 'Key đã vượt quá ' + maxDev + ' máy kích hoạt.' });
        }
        used.push(deviceId);
        sh.getRange(i + 1, 6).setValue(used.join(';'));
        if (!rows[i][7]) sh.getRange(i + 1, 8).setValue(nowStr);
      }
      return jsonOut({ ok: true, status: 'active', tier, expiresAt, maxDevices: maxDev, ownerName: note, message: 'Kích hoạt bản quyền thành công!' });
    }
    return jsonOut({ ok: false, status: 'invalid', message: 'Không tìm thấy mã Key này trên hệ thống.' });
  }

  return jsonOut({ ok: false, message: 'Action không hợp lệ' });
}`;
