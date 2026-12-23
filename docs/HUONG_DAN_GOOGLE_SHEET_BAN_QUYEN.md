# Hướng dẫn tạo Google Sheet quản lý Key chuẩn mẫu bảng `DanhSachKey`

**Tên file Google Sheet:** `QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`  
**Tên tab danh sách Key:** `DanhSachKey`  
**Tác giả phần mềm:** Bùi Hoàng Thuấn

Bảng tính được thiết kế **đồng bộ 10 cột A → J**, header xanh đậm chữ trắng căn giữa, cố định dòng tiêu đề và có **menu thả xuống (Dropdown)** ở cột Trạng thái (`HoatDong`, `BiKhoa`, `HetHan`):

| Cột | Tiêu đề | Ý nghĩa |
|---|---|---|
| **A** | `Mã Key` | Mã kích hoạt dạng `BHT-XXXX-XXXX-XXXX` |
| **B** | `Tên khách hàng` | Tên người mua / giáo viên |
| **C** | `SĐT / Email` | Số điện thoại hoặc Email liên hệ |
| **D** | `Trạng thái` | Dropdown chọn nhanh: `HoatDong` · `BiKhoa` · `HetHan` |
| **E** | `Số ngày (0=Vĩnh viễn)` | Nhập `0` = Vĩnh viễn, `30` = 30 ngày, `365` = 1 năm (tính từ lúc kích hoạt) |
| **F** | `Ngày hết hạn` | Apps Script **tự động tính** `Ngày kích hoạt + Số ngày` khi khách nhập Key |
| **G** | `Mã máy (HWID)` | Apps Script **tự động ghi** Mã máy (`BHT-WIN-...`) của khách |
| **H** | `Ngày kích hoạt` | Thời điểm khách kích hoạt thành công (`dd/MM/yyyy HH:mm:ss`) |
| **I** | `Lần cuối kiểm tra` | Thời điểm phần mềm kiểm tra lại bản quyền gần nhất |
| **J** | `Ghi chú` | Ví dụ: `Gói 1 năm (tính từ lúc kích hoạt)`, `Gói Vĩnh viễn`... |

---

## Bước 1: Tạo Google Sheet mới
1. Truy cập https://sheets.google.com → bấm **Tạo bảng tính trống**.
2. Đổi tên file ở góc trên bên trái thành: **`QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`**.

---

## Bước 2: Dán mã Google Apps Script tự tạo bảng chuẩn & quản lý Key
1. Chọn menu **Tiện ích mở rộng (Extensions) → Apps Script**.
2. Xóa toàn bộ mã cũ và dán nguyên đoạn mã sau, rồi bấm **Lưu (`Ctrl + S`)**:

```javascript
/**
 * Google Apps Script — QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD
 * Giao diện bảng DanhSachKey chuẩn 10 cột (A:J) + Dropdown Trạng thái
 * Tác giả: Bùi Hoàng Thuấn
 */

const SPREADSHEET_TITLE = 'QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD';
const SHEET_KEYS = 'DanhSachKey';
const SHEET_CONFIG = 'Config';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔑 Quản Lý Key BHT')
    .addItem('1. Khởi tạo bảng DanhSachKey chuẩn (như mẫu)', 'initDanhSachKeySheet')
    .addSeparator()
    .addItem('2. Tạo 1 Key mới (nhập Tên, SĐT, Số ngày)', 'menuCreateSingleKey')
    .addItem('3. Tạo nhanh 5 Key Vĩnh viễn (Số ngày = 0)', 'menuCreate5LifetimeKeys')
    .addItem('4. Tạo nhanh 5 Key 1 Năm (Số ngày = 365)', 'menuCreate5YearlyKeys')
    .addToUi();
}

function initDanhSachKeySheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getName() !== SPREADSHEET_TITLE) {
    ss.rename(SPREADSHEET_TITLE);
  }

  let sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_KEYS);
  }

  const headers = [
    'Mã Key',
    'Tên khách hàng',
    'SĐT / Email',
    'Trạng thái',
    'Số ngày (0=Vĩnh viễn)',
    'Ngày hết hạn',
    'Mã máy (HWID)',
    'Ngày kích hoạt',
    'Lần cuối kiểm tra',
    'Ghi chú',
  ];

  // Định dạng dòng tiêu đề A1:J1 màu xanh đậm, chữ trắng, in đậm, căn giữa
  const headerRange = sh.getRange(1, 1, 1, headers.length);
  headerRange.setValues([headers]);
  headerRange
    .setBackground('#1e3a8a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');
  sh.setRowHeight(1, 28);
  sh.setFrozenRows(1);

  // Căn chỉnh độ rộng cột đẹp mắt
  const widths = [175, 160, 140, 110, 155, 150, 210, 150, 150, 230];
  widths.forEach((w, idx) => sh.setColumnWidth(idx + 1, w));

  // Dropdown Trạng thái ở cột D (D2:D500)
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['HoatDong', 'BiKhoa', 'HetHan'], true)
    .setAllowInvalid(false)
    .build();
  sh.getRange('D2:D500').setDataValidation(statusRule);

  // Căn phải cột Số ngày (E)
  sh.getRange('E2:E500').setHorizontalAlignment('right');

  // Thêm 1 dòng mẫu nếu bảng đang trống
  if (sh.getLastRow() < 2) {
    sh.appendRow([
      generateKeyCode(),
      'admin',
      '',
      'HoatDong',
      0,
      'Vĩnh viễn',
      '',
      '',
      '',
      'Key mẫu Vĩnh viễn (tính từ lúc kích hoạt)',
    ]);
  }

  // Tạo tab Config cho kiểm tra cập nhật phần mềm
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
      'BHT pdf to word v3.0.0 — Tác giả Bùi Hoàng Thuấn.',
    ]);
    cfgSheet.getRange('1:1').setFontWeight('bold').setBackground('#dcfce7');
  }

  SpreadsheetApp.getUi().alert('Đã khởi tạo xong bảng DanhSachKey chuẩn!');
}

function generateKeyCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return 'BHT-' + seg() + '-' + seg() + '-' + seg();
}

function appendKeys(count, customerName, contact, days, note) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_KEYS);
  if (!sh) {
    initDanhSachKeySheet();
    sh = ss.getSheetByName(SHEET_KEYS);
  }

  const existing = new Set(
    sh
      .getRange(1, 1, Math.max(1, sh.getLastRow()), 1)
      .getValues()
      .map((r) => String(r[0] || '').trim().toUpperCase())
  );

  const rows = [];
  const dNum = Math.max(0, parseInt(days, 10) || 0);
  const autoNote =
    note || (dNum === 0 ? 'Gói Vĩnh viễn' : 'Gói ' + dNum + ' ngày (tính từ lúc kích hoạt)');

  while (rows.length < count) {
    const code = generateKeyCode();
    if (existing.has(code)) continue;
    existing.add(code);
    rows.push([
      code,
      customerName || '',
      contact || '',
      'HoatDong',
      dNum,
      dNum === 0 ? 'Vĩnh viễn' : '',
      '',
      '',
      '',
      autoNote,
    ]);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 10).setValues(rows);
}

function menuCreateSingleKey() {
  const ui = SpreadsheetApp.getUi();
  const rName = ui.prompt('Tạo Key mới (1/3)', 'Nhập Tên khách hàng:', ui.ButtonSet.OK_CANCEL);
  if (rName.getSelectedButton() !== ui.Button.OK) return;

  const rContact = ui.prompt('Tạo Key mới (2/3)', 'Nhập SĐT / Email (có thể bỏ trống):', ui.ButtonSet.OK_CANCEL);
  if (rContact.getSelectedButton() !== ui.Button.OK) return;

  const rDays = ui.prompt(
    'Tạo Key mới (3/3)',
    'Nhập Số ngày sử dụng (0 = Vĩnh viễn, 30 = 1 tháng, 365 = 1 năm):',
    ui.ButtonSet.OK_CANCEL
  );
  if (rDays.getSelectedButton() !== ui.Button.OK) return;

  const days = Math.max(0, parseInt(rDays.getResponseText(), 10) || 0);
  appendKeys(1, rName.getResponseText(), rContact.getResponseText(), days, '');
  ui.alert('Đã tạo 1 Key mới ở dòng cuối tab DanhSachKey!');
}

function menuCreate5LifetimeKeys() {
  appendKeys(5, '', '', 0, 'Gói Vĩnh viễn');
  SpreadsheetApp.getUi().alert('Đã tạo 5 Key Vĩnh viễn mới trong DanhSachKey!');
}

function menuCreate5YearlyKeys() {
  appendKeys(5, '', '', 365, 'Gói 365 ngày (tính từ lúc kích hoạt)');
  SpreadsheetApp.getUi().alert('Đã tạo 5 Key 1 năm (365 ngày) trong DanhSachKey!');
}

function formatVnDateTime(dt) {
  return Utilities.formatDate(dt, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss');
}

function parseVnOrIsoDate(str) {
  const s = String(str || '').trim();
  if (!s || /vĩnh viễn/i.test(s)) return null;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (dmy) {
    return new Date(
      Number(dmy[3]),
      Number(dmy[2]) - 1,
      Number(dmy[1]),
      Number(dmy[4] || 23),
      Number(dmy[5] || 59),
      Number(dmy[6] || 59)
    );
  }
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 23, 59, 59) : null;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'version';
  if (action === 'version') {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_CONFIG);
    const map = { latestVersion: '3.0.0', downloadUrl: '', releaseNotes: '' };
    if (sh) {
      const vals = sh.getDataRange().getValues();
      for (let i = 1; i < vals.length; i++) {
        if (vals[i][0]) map[String(vals[i][0]).trim()] = String(vals[i][1] || '').trim();
      }
    }
    return jsonOut({ ok: true, ...map });
  }
  return jsonOut({ ok: true, service: SPREADSHEET_TITLE });
}

function doPost(e) {
  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (payload.action !== 'activate' && payload.action !== 'verify') {
    return jsonOut({ ok: false, status: 'invalid', message: 'Yêu cầu không hợp lệ.' });
  }

  const key = String(payload.key || '').trim().toUpperCase();
  const deviceId = String(payload.deviceId || '').trim();
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KEYS);
  if (!sh) return jsonOut({ ok: false, status: 'invalid', message: 'Chưa khởi tạo tab DanhSachKey.' });

  const rows = sh.getDataRange().getValues();
  const now = new Date();
  const nowStr = formatVnDateTime(now);

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() !== key) continue;

    const rowIdx = i + 1;
    const customerName = String(rows[i][1] || '').trim();
    const status = String(rows[i][3] || 'HoatDong').trim();
    const days = Math.max(0, parseInt(rows[i][4], 10) || 0);
    let expiresStr = String(rows[i][5] || '').trim();
    const boundHwid = String(rows[i][6] || '').trim();
    const activatedStr = String(rows[i][7] || '').trim();

    if (/BiKhoa|REVOKED|KHOA/i.test(status)) {
      return jsonOut({
        ok: false,
        status: 'revoked',
        message: 'Mã Key này đã bị khóa bởi tác giả Bùi Hoàng Thuấn.',
      });
    }

    if (/HetHan|EXPIRED/i.test(status)) {
      return jsonOut({
        ok: false,
        status: 'expired',
        expiresAt: expiresStr,
        message: 'Mã Key này đã hết hạn sử dụng.',
      });
    }

    // Kiểm tra trùng khớp Mã máy (HWID)
    if (boundHwid && deviceId && boundHwid !== deviceId) {
      return jsonOut({
        ok: false,
        status: 'invalid',
        message: 'Key này đã được kích hoạt trên một máy tính khác.',
      });
    }

    // Nếu là lần kích hoạt đầu tiên -> tự ghi Mã máy, Ngày kích hoạt & tính Ngày hết hạn
    if (!activatedStr) {
      if (deviceId) sh.getRange(rowIdx, 7).setValue(deviceId); // Cột G: Mã máy (HWID)
      sh.getRange(rowIdx, 8).setValue(nowStr);                  // Cột H: Ngày kích hoạt
      if (days === 0) {
        expiresStr = 'Vĩnh viễn';
      } else {
        const expDate = new Date(now.getTime() + days * 86400000);
        expiresStr = formatVnDateTime(expDate);
      }
      sh.getRange(rowIdx, 6).setValue(expiresStr);              // Cột F: Ngày hết hạn
    } else if (days > 0 && expiresStr) {
      const expDt = parseVnOrIsoDate(expiresStr);
      if (expDt && now > expDt) {
        sh.getRange(rowIdx, 4).setValue('HetHan');
        return jsonOut({
          ok: false,
          status: 'expired',
          expiresAt: expiresStr,
          message: 'Mã Key đã hết hạn vào ' + expiresStr + '.',
        });
      }
    }

    sh.getRange(rowIdx, 9).setValue(nowStr);                    // Cột I: Lần cuối kiểm tra
    const tierLabel = days === 0 ? 'Vĩnh viễn' : 'Gói ' + days + ' ngày';

    return jsonOut({
      ok: true,
      status: 'active',
      tier: tierLabel,
      ownerName: customerName,
      expiresAt: expiresStr || 'Vĩnh viễn',
      maxDevices: 1,
      message: 'Kích hoạt bản quyền thành công (' + tierLabel + ')!',
    });
  }

  return jsonOut({
    ok: false,
    status: 'invalid',
    message: 'Mã Key không tồn tại trên hệ thống.',
  });
}
```

---

## Bước 3: Khởi tạo & Sử dụng trên Google Sheet
1. Quay lại Google Sheet bấm **`F5`** tải lại trang → bấm menu **`🔑 Quản Lý Key BHT` → `1. Khởi tạo bảng DanhSachKey chuẩn (như mẫu)`** (cấp quyền lần đầu).
2. Bảng **`DanhSachKey`** sẽ tự định dạng y hệt ảnh mẫu của bạn (header xanh đậm, dropdown `HoatDong` / `BiKhoa` / `HetHan` ở cột D).
3. Trong **Apps Script**, bấm **Triển khai → Tệp triển khai mới → Ứng dụng web** (*Thực thi: Tôi*, *Quyền truy cập: Bất kỳ ai*) → copy link `.../exec` dán vào `defaultLicenseSheetUrl` trong [`src/config/appInfo.ts`](../src/config/appInfo.ts) rồi đóng gói lại `.exe`.
