const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("plume", {
  getState: () => ipcRenderer.invoke("app:get-state"),
  listModels: () => ipcRenderer.invoke("app:list-models"),
  testModelTools: model => ipcRenderer.invoke("app:test-model-tools", model),
  getReviewChanges: () => ipcRenderer.invoke("app:get-review-changes"),
  listWorkspaceDirectory: path => ipcRenderer.invoke("app:list-workspace-directory", path),
  readWorkspaceFile: path => ipcRenderer.invoke("app:read-workspace-file", path),
  acceptChange: id => ipcRenderer.invoke("app:accept-change", id),
  rejectChange: id => ipcRenderer.invoke("app:reject-change", id),
  revertChange: id => ipcRenderer.invoke("app:revert-change", id),
  getConversation: id => ipcRenderer.invoke("app:get-conversation", id),
  createConversation: () => ipcRenderer.invoke("app:create-conversation"),
  saveConversation: value => ipcRenderer.invoke("app:save-conversation", value),
  deleteConversation: id => ipcRenderer.invoke("app:delete-conversation", id),
  addMemory: content => ipcRenderer.invoke("app:add-memory", content),
  deleteMemory: id => ipcRenderer.invoke("app:delete-memory", id),
  updateSettings: values => ipcRenderer.invoke("app:update-settings", values),
  chooseWorkspace: () => ipcRenderer.invoke("app:choose-workspace"),
  captureScreen: () => ipcRenderer.invoke("app:capture-screen"),
  sendMessage: payload => ipcRenderer.invoke("app:send-message", payload),
  openDataFolder: () => ipcRenderer.invoke("app:open-data-folder"),
  onAgentEvent: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("agent:event", handler);
    return () => ipcRenderer.removeListener("agent:event", handler);
  }
});
