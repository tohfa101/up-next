"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("upnext", {
  getState: () => ipcRenderer.invoke("get-state"),
  onState: cb => ipcRenderer.on("state", (_e, s) => cb(s)),
  signIn: () => ipcRenderer.send("sign-in"),
  pickClient: () => ipcRenderer.send("pick-client"),
  cancelSignIn: () => ipcRenderer.send("cancel-sign-in"),
  refresh: () => ipcRenderer.send("refresh"),
  hide: () => ipcRenderer.send("hide"),
  menu: () => ipcRenderer.send("menu"),
  help: () => ipcRenderer.send("open-help")
});
