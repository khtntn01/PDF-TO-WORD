const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB_ROOT = path.join(__dirname, 'web-dist');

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

function startLocalStaticServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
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
              title: 'BHT pdf to word v3.0',
              message: 'BHT pdf to word — Chuyển đề PDF & Ảnh sang Word (.docx)',
              detail:
                'Phần mềm hỗ trợ chuyển đổi đề thi PDF và ảnh chụp sang Word giữ nguyên công thức Toán/Lý/Hóa và hình vẽ.\nTác giả: Bùi Hoàng Thuận.',
            });
          },
        },
      ],
    },
    {
      label: 'Mời ly cafe',
      submenu: [
        {
          label: 'Giới thiệu, Phiên bản & Kích hoạt bản quyền (VietQR)',
          click: () => dispatchRendererEvent('bht-open-coffee'),
        },
        {
          label: 'Tạo mã Key & Quản lý bản quyền qua Google Sheet',
          click: () => dispatchRendererEvent('bht-open-coffee-license'),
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

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (server) {
    server.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
