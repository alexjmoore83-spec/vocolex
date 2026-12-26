import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  getServerUrl: () => {
    return new Promise<string>((resolve) => {
      const handler = (_event: any, url: string) => {
        ipcRenderer.removeListener('server-url-response', handler);
        resolve(url);
      };
      ipcRenderer.once('server-url-response', handler);
      ipcRenderer.send('server-url');
    });
  },
});
