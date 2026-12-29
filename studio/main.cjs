const { app, BrowserWindow, ipcMain, protocol, net } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLibrary, appendAnimation, endpoint } = require('./library.cjs');
app.setName('Bhai-ped Studio');
app.setDesktopName('bhaiped-studio.desktop');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);
const origin = 'studio://app/';
let win;
function start() {
  const root = path.join(__dirname, 'dist');
  protocol.handle('studio', (req) => {
    const url = new URL(req.url);
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (url.host !== 'app' || !file.startsWith(root + path.sep))
      return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).href);
  });
  win = new BrowserWindow({
    width: 1672,
    height: 941,
    minWidth: 990,
    minHeight: 655,
    frame: false,
    show: false,
    title: 'Bhai-ped Studio',
    backgroundColor: '#1b1c1f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  const handle = (key, fn) =>
    ipcMain.handle(key, (event, ...args) => {
      if (
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== origin + 'index.html'
      )
        throw Error('Unknown document');
      return fn(...args);
    });
  handle('read', () => readLibrary(endpoint));
  handle('save', (animation) => appendAnimation(endpoint, animation));
  handle('window', (action) => {
    if (action === 'close') win.close();
    if (action === 'minimize') win.minimize();
    if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
  });
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });
  win.loadURL(origin + 'index.html');
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start);
}
