import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('electron', {
    getServerUrl: () => {
        return new Promise((resolve) => {
            const handler = (_event, url) => {
                ipcRenderer.removeListener('server-url-response', handler);
                resolve(url);
            };
            ipcRenderer.once('server-url-response', handler);
            ipcRenderer.send('server-url');
        });
    },
});
//# sourceMappingURL=preload.js.map