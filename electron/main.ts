import { app, BrowserWindow, Menu, ipcMain, dialog } from 'electron';
import { spawn, ChildProcess } from 'child_process';
import { join } from 'path';
import { existsSync, mkdirSync, cpSync } from 'fs';
import http from 'http';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
const SERVER_PORT = 8787;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;

const isDevelopment = !app.isPackaged;
const appPath = app.getAppPath();
const resourceRoot = isDevelopment ? appPath : process.resourcesPath;
const pythonPath = existsSync(join(resourceRoot, 'venv', 'bin', 'python'))
  ? join(resourceRoot, 'venv', 'bin', 'python')
  : join(resourceRoot, '.venv', 'bin', 'python');

function checkHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${SERVER_URL}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function ensureUserDataDir(): string {
  const dataDir = join(app.getPath('userData'), 'data');
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = join(dataDir, 'vocolex.db');
  const bundledData = join(resourceRoot, 'data');
  if (!existsSync(dbPath) && existsSync(bundledData)) {
    const bundledDemo = join(bundledData, 'demo');
    const targetDemo = join(dataDir, 'demo');
    if (existsSync(bundledDemo) && !existsSync(targetDemo)) {
      cpSync(bundledDemo, targetDemo, { recursive: true });
    }
    const bundledDb = join(bundledData, 'vocolex.db');
    if (existsSync(bundledDb)) {
      cpSync(bundledDb, dbPath);
    }
  }
  return dataDir;
}

async function startServer(): Promise<void> {
  if (await checkHealth()) {
    console.log('Vocolex server is already running.');
    return;
  }

  if (!existsSync(pythonPath)) {
    throw new Error(`Python environment not found at ${pythonPath}`);
  }

  const dataDir = isDevelopment ? join(appPath, 'data') : ensureUserDataDir();
  const webDistDir = join(resourceRoot, 'web', 'dist');

  console.log(`Starting server: ${pythonPath} -m uvicorn server.main:app --host 127.0.0.1 --port ${SERVER_PORT}`);

  serverProcess = spawn(
    pythonPath,
    ['-m', 'uvicorn', 'server.main:app', '--host', '127.0.0.1', '--port', String(SERVER_PORT)],
    {
      cwd: resourceRoot,
      env: {
        ...process.env,
        PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
        VOCELEX_DATA_DIR: dataDir,
        VOCELEX_WEB_DIST: webDistDir,
      },
      stdio: 'pipe',
    },
  );

  serverProcess.stdout?.on('data', (data) => {
    console.log(`[Server] ${data}`);
  });

  serverProcess.stderr?.on('data', (data) => {
    console.error(`[Server] ${data}`);
  });

  serverProcess.on('error', (error) => {
    console.error(`Failed to start server: ${error}`);
  });

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await checkHealth()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Vocolex local server timed out while starting.');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'default',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    icon: join(resourceRoot, 'icon-512.png'),
  });

  const startUrl = isDevelopment ? 'http://localhost:5173' : SERVER_URL;
  mainWindow.loadURL(startUrl);

  if (isDevelopment) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createMenu() {
  const template: (Electron.MenuItemConstructorOptions | Electron.MenuItem)[] = [
    {
      label: 'Vocolex',
      submenu: [
        {
          label: 'About Vocolex',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('show-about');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Preferences',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('show-preferences');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Quit Vocolex',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            app.quit();
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', role: 'redo' },
        { type: 'separator' },
        { label: 'Cut', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: 'Copy', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: 'Paste', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

app.on('ready', async () => {
  try {
    if (process.platform === 'darwin' && app.dock) {
      const dockIcon = join(resourceRoot, 'icon-512.png');
      if (existsSync(dockIcon)) {
        app.dock.setIcon(dockIcon);
      }
    }
    console.log('Starting Vocolex server...');
    await startServer();
    console.log(`Server is running at ${SERVER_URL}`);

    createWindow();
    createMenu();
  } catch (error) {
    console.error('Failed to start app:', error);
    dialog.showErrorBox('Vocolex Startup Error', String(error));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

app.on('before-quit', () => {
  if (serverProcess) {
    console.log('Stopping server...');
    serverProcess.kill('SIGTERM');
    serverProcess = null;
  }
});

ipcMain.on('server-url', (event) => {
  event.reply('server-url-response', SERVER_URL);
});
