const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const WEB_ROOT = path.join(__dirname, 'web-dist');
const HKCU_REG_KEY = 'HKCU\\Software\\BHT\\PdfToWord';
const ANCHOR_SALT = 'BHT_PdfToWord_v3_2026_ThuAn_Anchor_Salt_98a1f';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

let server = null;
let mainWindow = null;

function hmacHex(payload) {
  return crypto.createHmac('sha256', ANCHOR_SALT).update(payload).digest('hex');
}

function getHardwareDeviceId() {
  let machineSeed = '';
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500 }
    );
    const m = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    if (m && m[1]) machineSeed = m[1].trim();
  } catch {
    // Fallback to OS hostname/username if MachineGuid query unavailable
  }
  const basis = machineSeed || `${os.hostname()}|${os.platform()}|${os.arch()}`;
  const digest = crypto.createHash('sha256').update(`${ANCHOR_SALT}|${basis}`).digest('hex').toUpperCase();
  return `BHT-WIN-${digest.slice(0, 12)}`;
}

function readRegistryAnchor() {
  try {
    const out = execFileSync('reg', ['query', HKCU_REG_KEY], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 2500,
    });
    const grab = (name) => {
      const m = out.match(new RegExp(`^\\s*${name}\\s+REG_SZ\\s+([^\\r\\n]+)$`, 'im'));
      return m && m[1] ? m[1].trim() : '';
    };
    const deviceId = grab('DeviceId');
    const firstRunMs = Number(grab('FirstRunMs'));
    const lastSeenMs = Number(grab('LastSeenMs'));
    const trialSig = grab('TrialSig');
    const licenseB64 = grab('LicenseB64');
    const licenseSig = grab('LicenseSig');
    return {
      found: Number.isFinite(firstRunMs) && firstRunMs > 0,
      deviceId,
      firstRunMs,
      lastSeenMs,
      trialSig,
      licenseB64,
      licenseSig,
    };
  } catch {
    return null;
  }
}

function writeRegistryAnchor({ deviceId, firstRunMs, lastSeenMs, trialSig, licenseB64, licenseSig }) {
  const regSet = (name, val) => {
    try {
      execFileSync('reg', ['add', HKCU_REG_KEY, '/v', name, '/t', 'REG_SZ', '/d', String(val), '/f'], {
        windowsHide: true,
        timeout: 2500,
      });
    } catch {
      // Ignore individual registry write failures
    }
  };
  regSet('DeviceId', deviceId);
  regSet('FirstRunMs', firstRunMs);
  regSet('LastSeenMs', lastSeenMs);
  regSet('TrialSig', trialSig);
  if (licenseB64 && licenseSig) {
    regSet('LicenseB64', licenseB64);
    regSet('LicenseSig', licenseSig);
  } else {
    try {
      execFileSync('reg', ['delete', HKCU_REG_KEY, '/v', 'LicenseB64', '/f'], { windowsHide: true, timeout: 2000 });
      execFileSync('reg', ['delete', HKCU_REG_KEY, '/v', 'LicenseSig', '/f'], { windowsHide: true, timeout: 2000 });
    } catch {
      // ignore if absent
    }
  }
}

function getBackupAnchorPaths() {
  const paths = [];
  const localApp = process.env.LOCALAPPDATA;
  if (localApp) {
    paths.push(path.join(localApp, 'BHT_Common_Cache', '.sys_anchor.dat'));
  }
  try {
    paths.push(path.join(app.getPath('appData'), 'Microsoft', 'BhtPdfWord', 'anchor.dat'));
  } catch {
    // ignore
  }
  return paths;
}

function verifyTrialRecord(rec, hwDeviceId) {
  if (!rec || !Number.isFinite(rec.firstRunMs) || !Number.isFinite(rec.lastSeenMs)) return false;
  if (rec.firstRunMs <= 0 || rec.lastSeenMs < rec.firstRunMs) return false;
  const targetDevice = rec.deviceId || hwDeviceId;
  const expected = hmacHex(`TRIAL|${targetDevice}|${rec.firstRunMs}|${rec.lastSeenMs}`);
  if (rec.trialSig === expected) return true;
  // Also accept direct hwDeviceId binding if written cleanly
  return rec.trialSig === hmacHex(`TRIAL|${hwDeviceId}|${rec.firstRunMs}|${rec.lastSeenMs}`);
}

function decodeVerifiedLicense(licenseB64, licenseSig, hwDeviceId) {
  if (!licenseB64 || !licenseSig) return null;
  if (licenseSig !== hmacHex(`LIC|${hwDeviceId}|${licenseB64}`)) return null;
  try {
    const json = Buffer.from(licenseB64, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function reconcileDesktopTrialAndLicense(incomingFirstRunMs = 0, incomingLastSeenMs = 0) {
  const hwDeviceId = getHardwareDeviceId();
  const nowMs = Date.now();
  const rawRecords = [];

  const regRec = readRegistryAnchor();
  if (regRec && regRec.found) rawRecords.push(regRec);

  for (const fp of getBackupAnchorPaths()) {
    try {
      if (fs.existsSync(fp)) {
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          rawRecords.push({ ...parsed, found: true });
        }
      }
    } catch {
      rawRecords.push({ found: true, corrupted: true });
    }
  }

  const validRecords = rawRecords.filter((r) => !r.corrupted && verifyTrialRecord(r, hwDeviceId));
  const tampered = rawRecords.length > 0 && validRecords.length === 0;

  let firstRunMs = nowMs;
  let lastSeenMs = nowMs;
  let license = null;

  if (validRecords.length > 0) {
    firstRunMs = Math.min(...validRecords.map((r) => r.firstRunMs));
    lastSeenMs = Math.max(nowMs, ...validRecords.map((r) => r.lastSeenMs));
    for (const r of validRecords) {
      const dec = decodeVerifiedLicense(r.licenseB64, r.licenseSig, hwDeviceId);
      if (dec && dec.status === 'active') {
        license = dec;
        break;
      }
    }
  } else if (tampered) {
    // Anchors existed on disk/registry but signature check failed -> force expired trial state
    firstRunMs = nowMs - 31 * 86400 * 1000;
    lastSeenMs = nowMs;
  } else {
    // Never downgrade firstRunMs to a suspicious future date, only honor earlier non-future valid browser timestamp if within reason
    if (Number.isFinite(incomingFirstRunMs) && incomingFirstRunMs > 1700000000000 && incomingFirstRunMs <= nowMs) {
      firstRunMs = Math.min(firstRunMs, incomingFirstRunMs);
    }
    if (Number.isFinite(incomingLastSeenMs) && incomingLastSeenMs > lastSeenMs) {
      lastSeenMs = incomingLastSeenMs;
    }
  }

  persistAllAnchors({ deviceId: hwDeviceId, firstRunMs, lastSeenMs, license });
  return {
    ok: true,
    isDesktop: true,
    deviceId: hwDeviceId,
    firstRunMs,
    lastSeenMs,
    tampered,
    license,
  };
}

function persistAllAnchors({ deviceId, firstRunMs, lastSeenMs, license }) {
  const trialSig = hmacHex(`TRIAL|${deviceId}|${firstRunMs}|${lastSeenMs}`);
  let licenseB64 = '';
  let licenseSig = '';
  if (license && license.status === 'active') {
    licenseB64 = Buffer.from(JSON.stringify(license), 'utf8').toString('base64');
    licenseSig = hmacHex(`LIC|${deviceId}|${licenseB64}`);
  }

  writeRegistryAnchor({ deviceId, firstRunMs, lastSeenMs, trialSig, licenseB64, licenseSig });

  const filePayload = JSON.stringify({
    deviceId,
    firstRunMs,
    lastSeenMs,
    trialSig,
    licenseB64,
    licenseSig,
  });
  for (const fp of getBackupAnchorPaths()) {
    try {
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, filePayload, 'utf8');
    } catch {
      // ignore individual disk write failures
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      if (raw.length < 131072) raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function startLocalStaticServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      const reqPath = (req.url || '/').split('?')[0];

      if (reqPath === '/__bht_api/state' && req.method === 'GET') {
        const state = reconcileDesktopTrialAndLicense();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(state));
        return;
      }

      if (reqPath === '/__bht_api/trial-sync' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const state = reconcileDesktopTrialAndLicense(
          Number(body.firstRunMs) || 0,
          Number(body.lastSeenMs) || 0
        );
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(state));
        return;
      }

      if (reqPath === '/__bht_api/license' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const current = reconcileDesktopTrialAndLicense();
        const nextLicense = body.license && body.license.status === 'active' ? body.license : null;
        persistAllAnchors({
          deviceId: current.deviceId,
          firstRunMs: current.firstRunMs,
          lastSeenMs: Math.max(current.lastSeenMs, Date.now()),
          license: nextLicense,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true, deviceId: current.deviceId, license: nextLicense }));
        return;
      }

      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(WEB_ROOT, safePath === '/' ? 'index.html' : safePath);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(WEB_ROOT, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      fs.createReadStream(filePath)
        .on('error', () => {
          res.statusCode = 404;
          res.end('Not found');
        })
        .pipe(res);
    });

    srv.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
      } else {
        reject(err);
      }
    });

    server = srv;
    srv.listen(41730, '127.0.0.1', () => {
      resolve(srv.address().port);
    });
  });
}

function buildAppMenu(win) {
  const dispatchRendererEvent = (eventName) => {
    win.webContents
      .executeJavaScript(`window.dispatchEvent(new CustomEvent('${eventName}'))`)
      .catch(() => {});
  };

  const template = [
    {
      label: 'Tệp',
      submenu: [
        {
          label: 'Về trang chủ',
          accelerator: 'CmdOrCtrl+H',
          click: () => dispatchRendererEvent('bht-go-home'),
        },
        {
          label: 'Tải lại ứng dụng',
          accelerator: 'CmdOrCtrl+R',
          click: () => win.reload(),
        },
        { type: 'separator' },
        {
          label: 'Thoát',
          accelerator: 'Alt+F4',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'Cấu hình API Key',
      submenu: [
        {
          label: 'Mở menu Cấu hình API Key & Chọn Model Gemini',
          click: () => dispatchRendererEvent('bht-open-api-tab'),
        },
        {
          label: 'Quản lý nhiều Key song song (tối đa 8 Key)',
          click: () => dispatchRendererEvent('bht-open-key-pool'),
        },
        { type: 'separator' },
        {
          label: 'Hướng dẫn lấy Gemini API Key miễn phí 1 phút',
          click: () => dispatchRendererEvent('bht-open-key-guide'),
        },
      ],
    },
    {
      label: 'Trợ giúp',
      submenu: [
        {
          label: 'Hướng dẫn chi tiết từng chức năng, từng menu',
          accelerator: 'F1',
          click: () => dispatchRendererEvent('bht-open-manual'),
        },
        { type: 'separator' },
        {
          label: 'Giới thiệu BHT pdf to word',
          click: () => {
            dialog.showMessageBox(win, {
              type: 'info',
              title: 'BHT pdf to word v3.0.0',
              message: 'BHT pdf to word — Chuyển đề PDF & Ảnh sang Word (.docx)',
              detail:
                'Phần mềm hỗ trợ chuyển đổi đề thi PDF và ảnh chụp sang Word giữ nguyên công thức Toán/Lý/Hóa và hình vẽ.\nTác giả: Bùi Hoàng Thuấn.',
            });
          },
        },
      ],
    },
    {
      label: 'Mời ly cafe',
      submenu: [
        {
          label: 'Thông tin phiên bản, Kích hoạt bản quyền & VietQR',
          click: () => dispatchRendererEvent('bht-open-coffee'),
        },
        { type: 'separator' },
        {
          label: `Kiểm tra cập nhật (Phiên bản v${app.getVersion()})`,
          click: () => dispatchRendererEvent('bht-open-coffee-update'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const port = await startLocalStaticServer();

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 960,
    minHeight: 680,
    title: 'BHT pdf to word — Chuyển đề PDF & Ảnh sang Word giữ công thức và hình vẽ',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    backgroundColor: '#f8fafc',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  buildAppMenu(mainWindow);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

app.whenReady().then(() => {
  reconcileDesktopTrialAndLicense();
  createWindow();
});

app.on('window-all-closed', () => {
  if (server) {
    server.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
