const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("plume", {
  getState: () => ipcRenderer.invoke("app:get-state"),
  listModels: () => ipcRenderer.invoke("app:list-models"),
  testModelTools: model => ipcRenderer.invoke("app:test-model-tools", model),
  getReviewChanges: () => ipcRenderer.invoke("app:get-review-changes"),
  getTasks: () => ipcRenderer.invoke("app:get-tasks"),
  getDiscussions: () => ipcRenderer.invoke("app:get-discussions"),
  getProjectNotebook: () => ipcRenderer.invoke("app:get-project-notebook"),
  addProjectNotebookEntry: input => ipcRenderer.invoke("app:add-project-notebook-entry", input),
  updateProjectNotebookEntry: input => ipcRenderer.invoke("app:update-project-notebook-entry", input),
  deleteProjectNotebookEntry: id => ipcRenderer.invoke("app:delete-project-notebook-entry", id),
  getDiscussion: id => ipcRenderer.invoke("app:get-discussion", id),
  getAIProviders: () => ipcRenderer.invoke("app:get-ai-providers"),
  saveAIProvider: input => ipcRenderer.invoke("app:save-ai-provider", input),
  discoverAIProviderModelsInput: input => ipcRenderer.invoke("app:discover-ai-provider-models-input", input),
  deleteAIProvider: id => ipcRenderer.invoke("app:delete-ai-provider", id),
  discoverAIProviderModels: id => ipcRenderer.invoke("app:discover-ai-provider-models", id),
  setDefaultDiscussionSeats: ids => ipcRenderer.invoke("app:set-default-discussion-seats", ids),
  startDiscussion: input => ipcRenderer.invoke("app:start-discussion", input),
  cancelDiscussion: () => ipcRenderer.invoke("app:cancel-discussion"),
  get3DEngineStatus: () => ipcRenderer.invoke("app:get-3d-engine-status"),
  choose3DEngineLocation: () => ipcRenderer.invoke("app:choose-3d-engine-location"),
  install3DEngine: () => ipcRenderer.invoke("app:install-3d-engine"),
  remove3DEngine: () => ipcRenderer.invoke("app:remove-3d-engine"),
  open3DEngine: () => ipcRenderer.invoke("app:open-3d-engine"),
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
