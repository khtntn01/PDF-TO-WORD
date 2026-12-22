# Hướng dẫn tạo Google Sheet tạo mã Key & quản lý bản quyền

**Tên file Google Sheet:** `QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`  
**Tác giả phần mềm:** Bùi Hoàng Thuấn

---

## Bước 1: Tạo Google Sheet mới
1. Truy cập Google Sheets (https://sheets.google.com) và bấm **Tạo bảng tính trống**.
2. Đổi tên file bảng tính ở góc trên bên trái thành chính xác:
   **`QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`**

---

## Bước 2: Dán mã Google Apps Script để tự động tạo Key & kích hoạt trực tuyến
1. Trong file Google Sheet `QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`, chọn menu **Tiện ích mở rộng (Extensions) → Apps Script**.
2. Xóa toàn bộ mã mặc định (`function myFunction() {}`) và dán nguyên đoạn mã dưới đây vào, rồi bấm **Lưu (`Ctrl + S`)**:

```javascript
/**
 * Google Apps Script — QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD
 * Tác giả: Bùi Hoàng Thuấn
 */

const SPREADSHEET_TITLE = 'QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD';
const SHEET_KEYS = 'Keys';
const SHEET_CONFIG = 'Config';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔑 ' + SPREADSHEET_TITLE)
    .addItem('1. Khởi tạo Sheet Keys & Config chuẩn', 'initLicenseSheets')
    .addItem('2. Tạo 10 Key PRO (Vĩnh viễn / 2 máy)', 'menuCreate10ProKeys')
    .addItem('3. Tạo 10 Key PRO 1 năm (2 máy)', 'menuCreate10YearlyKeys')
    .addItem('4. Tạo 1 Key VIP theo ghi chú nhanh', 'menuCreateCustomKeyPrompt')
    .addToUi();
}

function initLicenseSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getName() !== SPREADSHEET_TITLE) {
    ss.rename(SPREADSHEET_TITLE);
  }

  let keySheet = ss.getSheetByName(SHEET_KEYS);
  if (!keySheet) {
    keySheet = ss.insertSheet(SHEET_KEYS);
    keySheet.appendRow([
      'Key',
      'TrangThai',
      'GoiBanQuyen',
      'NgayHetHan',
      'SoMayToiDa',
      'MayDaKichHoat',
      'GhiChu',
      'NgayKichHoat',
    ]);
    keySheet.setFrozenRows(1);
    keySheet.getRange('1:1').setFontWeight('bold').setBackground('#dbeafe');
  }

  let cfgSheet = ss.getSheetByName(SHEET_CONFIG);
  if (!cfgSheet) {
    cfgSheet = ss.insertSheet(SHEET_CONFIG);
    cfgSheet.appendRow(['ThongSo', 'GiaTri']);
    cfgSheet.appendRow(['latestVersion', '3.0.0']);
    cfgSheet.appendRow([
      'downloadUrl',
      'https://github.com/khtntn01/PDF-TO-WORD/releases/latest',
    ]);
    cfgSheet.appendRow([
      'releaseNotes',
      'BHT pdf to word v3.0.0 — Chuẩn công thức Word, giữ màu/cỡ chữ, dùng thử 30 ngày.',
    ]);
    cfgSheet.getRange('1:1').setFontWeight('bold').setBackground('#dcfce7');
  }

  SpreadsheetApp.getUi().alert('Đã khởi tạo xong Google Sheet: ' + SPREADSHEET_TITLE);
}

function generateKeyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return 'BHT-' + seg() + '-' + seg() + '-' + seg();
}

function appendGeneratedKeys(count, tier, expiresAt, maxDevices, note) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) {
    initLicenseSheets();
    sh = ss.getSheetByName(SHEET_KEYS);
  }
  const existing = new Set(
    sh
      .getRange(1, 1, Math.max(1, sh.getLastRow()), 1)
      .getValues()
      .map((r) => String(r[0] || '').trim().toUpperCase())
  );

  const rows = [];
  while (rows.length < count) {
    const code = generateKeyCode();
    if (existing.has(code)) continue;
    existing.add(code);
    rows.push([code, 'ACTIVE', tier, expiresAt, maxDevices, '', note, '']);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 8).setValues(rows);
}

function menuCreate10ProKeys() {
  appendGeneratedKeys(10, 'PRO', 'Vĩnh viễn', 2, 'Tạo trên Sheet');
  SpreadsheetApp.getUi().alert('Đã tạo thêm 10 Key PRO mới vào tab Keys!');
}

function menuCreate10YearlyKeys() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  const exp = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  appendGeneratedKeys(10, 'PRO-1Y', exp, 2, 'Gói 1 năm');
  SpreadsheetApp.getUi().alert('Đã tạo thêm 10 Key hạn 1 năm (' + exp + ')!');
}

function menuCreateCustomKeyPrompt() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('Tạo 1 Key VIP', 'Nhập ghi chú khách hàng (Tên / SĐT):', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  appendGeneratedKeys(1, 'VIP', 'Vĩnh viễn', 3, res.getResponseText() || 'Khách VIP');
  ui.alert('Đã tạo 1 Key VIP mới ở dòng cuối tab Keys!');
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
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

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'version';
  if (action === 'version') {
    return jsonOut({ ok: true, ...readConfigMap() });
  }
  return jsonOut({ ok: true, service: SPREADSHEET_TITLE });
}

function doPost(e) {
  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (payload.action !== 'activate') {
    return jsonOut({ ok: false, status: 'invalid', message: 'Yêu cầu không hợp lệ' });
  }

  const key = String(payload.key || '').trim().toUpperCase();
  const deviceId = String(payload.deviceId || '').trim();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) return jsonOut({ ok: false, status: 'invalid', message: 'Chưa có tab Keys' });

  const rows = sh.getDataRange().getValues();
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() !== key) continue;
    const status = String(rows[i][1] || 'ACTIVE').trim().toUpperCase();
    const tier = String(rows[i][2] || 'PRO').trim();
    const expiresAt = String(rows[i][3] || 'Vĩnh viễn').trim();
    const maxDev = Math.max(1, Number(rows[i][4]) || 1);
    const used = String(rows[i][5] || '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const note = String(rows[i][6] || '').trim();

    if (/REVOKED|KHOA|LOCKED|BLOCKED|HUY/.test(status)) {
      return jsonOut({
        ok: false,
        status: 'revoked',
        tier,
        expiresAt,
        message: 'Key bản quyền này đã bị khóa bởi tác giả Bùi Hoàng Thuấn.',
      });
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) && new Date(expiresAt + 'T23:59:59') < new Date()) {
      return jsonOut({
        ok: false,
        status: 'expired',
        tier,
        expiresAt,
        message: 'Key bản quyền đã hết hạn vào ngày ' + expiresAt + '.',
      });
    }

    if (deviceId && !used.includes(deviceId)) {
      if (used.length >= maxDev) {
        return jsonOut({
          ok: false,
          status: 'invalid',
          tier,
          maxDevices: maxDev,
          message: 'Key đã kích hoạt đủ ' + maxDev + ' máy tối đa.',
        });
      }
      used.push(deviceId);
      sh.getRange(i + 1, 6).setValue(used.join(';'));
      if (!rows[i][7]) sh.getRange(i + 1, 8).setValue(nowStr);
    }

    return jsonOut({
      ok: true,
      status: 'active',
      tier,
      expiresAt,
      maxDevices: maxDev,
      ownerName: note,
      message: 'Kích hoạt bản quyền thành công (' + tier + ')!',
    });
  }

  return jsonOut({
    ok: false,
    status: 'invalid',
    message: 'Mã Key không đúng hoặc chưa được cấp phát.',
  });
}
```

---

## Bước 3: Khởi tạo bảng & Tạo mã Key ngay trên Google Sheet
1. Quay lại tab Google Sheet `QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD` và bấm **F5 tải lại trang**.
2. Chờ 3 giây sẽ thấy menu **`🔑 QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`** ở thanh menu trên cùng của Google Sheet → bấm **`1. Khởi tạo Sheet Keys & Config chuẩn`** (cấp quyền lần đầu nếu Google hỏi).
3. Phần mềm tự tạo sẵn 2 tab:
   - Tab **`Keys`** gồm các cột: `Key`, `TrangThai` (`ACTIVE` hoặc `REVOKED`), `GoiBanQuyen` (`PRO`/`VIP`), `NgayHetHan` (`Vĩnh viễn` hoặc `YYYY-MM-DD`), `SoMayToiDa`, `MayDaKichHoat` (tự động ghi mã máy khi khách kích hoạt), `GhiChu` (tên khách/SĐT), `NgayKichHoat`.
   - Tab **`Config`** gồm: `latestVersion`, `downloadUrl`, `releaseNotes` (dùng cho nút **Kiểm tra cập nhật**).
4. Mỗi khi cần tạo Key bán cho khách, bấm **`🔑 QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`** → chọn **`2. Tạo 10 Key PRO`** hoặc **`4. Tạo 1 Key VIP theo ghi chú nhanh`**.
5. Khi cần khóa Key của một khách, chỉ cần sửa cột `TrangThai` của dòng đó từ `ACTIVE` thành **`REVOKED`** trực tiếp trên Google Sheet.

---

## Bước 4: Triển khai API & Gắn vào file cài đặt `.exe` trước khi phát hành
1. Trong **Apps Script**, bấm **Triển khai (Deploy) → Tệp triển khai mới (New deployment)** → chọn loại **Ứng dụng web (Web app)**:
   - **Thực thi với tư cách (Execute as):** `Tôi (Me)`
   - **Ai có quyền truy cập (Who has access):** `Bất kỳ ai (Anyone)`
2. Bấm **Triển khai** và sao chép URL dạng:
   `https://script.google.com/macros/s/.../exec`
3. Dán URL vừa sao chép vào thuộc tính `defaultLicenseSheetUrl` trong tệp [`src/config/appInfo.ts`](../src/config/appInfo.ts):
   ```ts
   defaultLicenseSheetUrl: 'https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec',
   ```
4. Đóng gói lại bộ cài đặt Windows (`npm run build` rồi chạy `npm run dist:all` trong `PDF2Word-Pro-Windows`) để xuất file `.exe` đã gắn cứng đường dẫn quản lý bản quyền riêng của bạn.
