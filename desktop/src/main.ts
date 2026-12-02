import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
  utilityProcess,
  type MenuItemConstructorOptions,
  type UtilityProcess,
} from 'electron';
import type { BackendMessage, BackendRequest, ImportRequest } from './ipc';

const BACKGROUND = '#0a0a0c';
const TITLE_BAR_HEIGHT = 52;

let mainWindow: BrowserWindow | null = null;
let backend: UtilityProcess | null = null;
let backendUrl: string | null = null;
let quitting = false;
const pendingReplies = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

function resourcesPath(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(app.getAppPath(), 'resources');
}

function splashUrl(): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;background:${BACKGROUND};color:#f5f5f7;font:500 13px -apple-system,'Segoe UI',system-ui,sans-serif;-webkit-app-region:drag}
    main{height:100%;display:grid;place-items:center;align-content:center;gap:18px}
    .mark{width:56px;height:56px;border-radius:15px;display:grid;place-items:center;background:linear-gradient(#ff5a4f,#d70015);box-shadow:0 10px 30px -6px rgba(255,59,48,.55)}
    .bar{width:140px;height:3px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden}
    .bar i{display:block;width:40%;height:100%;background:#ff453a;border-radius:3px;animation:s 1.1s cubic-bezier(.65,0,.35,1) infinite}
    @keyframes s{from{transform:translateX(-100%)}to{transform:translateX(260%)}}
    p{margin:0;color:rgba(235,235,245,.6)}
  </style></head><body><main>
    <div class="mark"><svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg></div>
    <div class="bar"><i></i></div><p>Opening the archive</p>
  </main></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function sendToBackend(message: BackendRequest): void {
  backend?.postMessage(message);
}

function requestBackend<T = void>(message: BackendRequest & { id: string }): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (!backend) {
      reject(new Error('The archive service is not running'));
      return;
    }
    pendingReplies.set(message.id, { resolve: (value) => resolve(value as T), reject });
    sendToBackend(message);
  });
}

function startBackend(): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'backend.cjs'), [], {
      serviceName: 'MAYDAY archive',
      stdio: 'inherit',
      env: {
        ...process.env,
        MAYDAY_DATA_DIR: app.getPath('userData'),
        MAYDAY_RESOURCES: resourcesPath(),
        MAYDAY_USER_AGENT: `MAYDAY-Desktop/${app.getVersion()}`,
      },
    });
    backend = child;

    child.on('message', (message: BackendMessage) => {
      switch (message.type) {
        case 'ready':
          resolve(`http://127.0.0.1:${message.port}/`);
          break;
        case 'fatal':
          reject(new Error(message.message));
          break;
        case 'import:status':
          mainWindow?.webContents.send('import:status', message.status);
          break;
        case 'reply': {
          const pending = pendingReplies.get(message.id);
          pendingReplies.delete(message.id);
          if (message.error) pending?.reject(new Error(message.error));
          else pending?.resolve(message.value);
          break;
        }
      }
    });

    child.on('exit', (code) => {
      backend = null;
      for (const pending of pendingReplies.values()) pending.reject(new Error('The archive service stopped'));
      pendingReplies.clear();
      if (quitting) return;
      if (!backendUrl) {
        reject(new Error(`Archive service exited with code ${code}`));
        return;
      }
      dialog.showErrorBox('MAYDAY', 'The archive service stopped unexpectedly. Please restart MAYDAY.');
      app.quit();
    });
  });
}

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: BACKGROUND,
    title: 'MAYDAY',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    titleBarOverlay:
      process.platform === 'darwin'
        ? undefined
        : { color: '#00000000', symbolColor: '#f5f5f7', height: TITLE_BAR_HEIGHT },
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [`--mayday-version=${app.getVersion()}`],
    },
  });

  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (backendUrl && url.startsWith(backendUrl)) return;
    if (url.startsWith('data:')) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });
  void window.loadURL(splashUrl());
  return window;
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...(app.isPackaged ? [] : [{ type: 'separator' as const }, { role: 'toggleDevTools' as const }]),
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc(): void {
  ipcMain.handle('import:start', async (_event, request: ImportRequest) => {
    const id = randomUUID();
    await requestBackend({ type: 'import:start', id, request });
    return id;
  });
  ipcMain.handle('import:cancel', (_event, id: string) => requestBackend({ type: 'import:cancel', id }));
  ipcMain.handle('import:list', () => requestBackend({ type: 'import:list', id: randomUUID() }));
  ipcMain.handle('settings:get', () => requestBackend({ type: 'settings:get', id: randomUUID() }));
  ipcMain.handle('settings:set', (_event, settings: { autoUpdate?: boolean }) =>
    requestBackend({ type: 'settings:set', id: randomUUID(), settings }),
  );
  ipcMain.handle('sync:now', () => requestBackend({ type: 'sync:now', id: randomUUID() }));
  ipcMain.handle('source:purge', (_event, source: string) =>
    requestBackend({ type: 'source:purge', id: randomUUID(), source }),
  );
  ipcMain.handle('dialog:open-file', async (_event, filters: Electron.FileFilter[]) => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle('shell:open-external', (_event, url: string) => {
    if (isSafeExternalUrl(url)) return shell.openExternal(url);
    return undefined;
  });
}

app.commandLine.appendSwitch('enable-unsafe-swiftshader');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    buildMenu();
    registerIpc();
    mainWindow = createWindow();
    try {
      backendUrl = await startBackend();
      await mainWindow.loadURL(backendUrl);
    } catch (error) {
      dialog.showErrorBox('MAYDAY could not start', error instanceof Error ? error.message : String(error));
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    sendToBackend({ type: 'shutdown' });
  });
}
