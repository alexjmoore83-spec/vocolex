import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import { spawn } from 'child_process';
import { join } from 'path';
import { existsSync } from 'fs';
import isDev from 'electron-is-dev';
let mainWindow = null;
let serverProcess = null;
const SERVER_PORT = 8787;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;
// Check if running in development or production
const isDevelopment = isDev;
const appPath = app.getAppPath();
const pythonPath = isDevelopment
    ? join(appPath, '.venv', 'bin', 'python')
    : join(process.resourcesPath, '.venv', 'bin', 'python');
async function startServer() {
    return new Promise((resolve, reject) => {
        // Check if Python is available
        if (!existsSync(pythonPath)) {
            console.error(`Python not found at ${pythonPath}`);
            reject(new Error('Python environment not found'));
            return;
        }
        const serverModule = isDevelopment
            ? join(appPath, 'server', 'main.py')
            : join(process.resourcesPath, 'server', 'main.py');
        console.log(`Starting server: ${pythonPath} -m uvicorn server.main:app --host 127.0.0.1 --port ${SERVER_PORT}`);
        serverProcess = spawn(pythonPath, [
            '-m',
            'uvicorn',
            'server.main:app',
            '--host',
            '127.0.0.1',
            '--port',
            String(SERVER_PORT),
        ], {
            cwd: isDevelopment ? appPath : process.resourcesPath,
            stdio: 'pipe',
        });
        serverProcess.stdout?.on('data', (data) => {
            console.log(`[Server] ${data}`);
            if (data.toString().includes('Application startup complete')) {
                resolve();
            }
        });
        serverProcess.stderr?.on('data', (data) => {
            console.error(`[Server Error] ${data}`);
        });
        serverProcess.on('error', (error) => {
            console.error(`Failed to start server: ${error}`);
            reject(error);
        });
        // Timeout after 30 seconds
        setTimeout(() => {
            resolve();
        }, 30000);
    });
}
function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 800,
        minHeight: 600,
        webPreferences: {
            preload: join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
        icon: join(__dirname, '..', 'icon-512.png'),
    });
    const startUrl = isDevelopment
        ? 'http://localhost:5173'
        : `file://${join(__dirname, '..', 'web', 'dist', 'index.html')}`;
    mainWindow.loadURL(startUrl);
    if (isDevelopment) {
        mainWindow.webContents.openDevTools();
    }
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}
function createMenu() {
    const template = [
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
        console.log('Starting Vocolex server...');
        await startServer();
        console.log(`Server is running at ${SERVER_URL}`);
        createWindow();
        createMenu();
    }
    catch (error) {
        console.error('Failed to start app:', error);
        app.quit();
    }
});
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});
app.on('before-quit', () => {
    if (serverProcess) {
        console.log('Stopping server...');
        serverProcess.kill();
    }
});
// IPC handlers
ipcMain.on('server-url', (event) => {
    event.reply('server-url-response', SERVER_URL);
});
//# sourceMappingURL=main.js.map