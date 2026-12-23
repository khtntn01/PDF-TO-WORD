export const APP_INFO = {
  name: 'BHT pdf to word',
  version: '3.0.0',
  releaseDate: '22/12/2026',
  author: 'Bùi Hoàng Thuấn',
  bankAccount: '8856390841',
  bankName: 'BIDV - PGD Sông Công',
  accountOwner: 'BUI HOANG THUAN',
  trialDays: 30,
  githubRepo: 'khtntn01/PDF-TO-WORD',
  // Tác giả dán link Google Apps Script Web App (/exec) hoặc Google Sheet CSV của file "QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD" vào đây trước khi build EXE:
  defaultLicenseSheetUrl:
    (import.meta.env.VITE_LICENSE_SHEET_URL as string | undefined) ||
    'https://script.google.com/macros/s/AKfycby6SkpeTkEDC3xFh3pOHyiZie5qjhMTL5v3lHDYGKnunARgqMBwk0LHKpya3SXfAkea/exec',
  defaultUpdateManifestUrl:
    (import.meta.env.VITE_UPDATE_MANIFEST_URL as string | undefined) ||
    'https://script.google.com/macros/s/AKfycby6SkpeTkEDC3xFh3pOHyiZie5qjhMTL5v3lHDYGKnunARgqMBwk0LHKpya3SXfAkea/exec',
} as const;
