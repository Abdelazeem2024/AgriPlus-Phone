const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getMachineId: () => ipcRenderer.invoke('get-machine-id'),
  // E-15: وحدة الصوت (aiVoice.cjs) كانت مشحونة وغير موصولة بالجسر ⇒ كود ميت.
  voiceStatus: () => ipcRenderer.invoke('voice-status'),
  // E-15: الواجهة بتسأل على aiVoiceAvailable وده مكانش معروض على الجسر أصلاً،
  // فالسؤال كان بيفضل undefined والزرار مايظهرش أبداً. بقى متعرض وبيقرا حالة الصوت.
  aiVoiceAvailable: () => ipcRenderer.invoke('voice-available'),
  voiceTranscribe: (payload) => ipcRenderer.invoke('voice-transcribe', payload),
  getAppPath: () => ipcRenderer.invoke('get-app-path'),
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
  saveFileDialog: (options) => ipcRenderer.invoke('save-file-dialog', options),
  openFileDialog: (options) => ipcRenderer.invoke('open-file-dialog', options),
  writeFile: (filePath, data) => ipcRenderer.invoke('write-file', filePath, data),
  appendFile: (filePath, data) => ipcRenderer.invoke('append-file', filePath, data),
  deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
  readFile: (filePath) => ipcRenderer.invoke('read-file', filePath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // SQLite Database
  dbLoad: () => ipcRenderer.invoke('db-load'),
  dbSave: (data, options) => ipcRenderer.invoke('db-save', data, options),
  // D-07: حفظ متزامن — بيرجّع نتيجة القاعدة قبل أي كتابة على المرآة المحلية
  dbSaveSync: (data, options) => ipcRenderer.sendSync('db-save-sync', data, options),
  dbExportJson: () => ipcRenderer.invoke('db-export-json'),
  dbImportJson: (json) => ipcRenderer.invoke('db-import-json', json),
  backupConfigGet: () => ipcRenderer.invoke('backup-config-get'),
  backupConfigChooseFolder: () => ipcRenderer.invoke('backup-config-choose-folder'),
  backupConfigSetEnabled: (enabled) => ipcRenderer.invoke('backup-config-set-enabled', enabled),
  backupRunNow: () => ipcRenderer.invoke('backup-run-now'),
  dbPath: () => ipcRenderer.invoke('db-path'),

  // License
  // AGP-098: معرّف الجهاز مايتبعتش من الواجهة — المعالج بيقراه بنفسه
  licenseValidate: (code) => ipcRenderer.invoke('license-validate', code),
  licenseClear: () => ipcRenderer.invoke('license-clear'),
  focusWindow: () => ipcRenderer.invoke('focus-window'),
  printToPdf: (orientation) => ipcRenderer.invoke('print-to-pdf', orientation),
  exportHtmlToPdf: (html, suggestedFileName, orientation) => ipcRenderer.invoke('export-html-to-pdf', html, suggestedFileName, orientation),
  showMessageSync: (message) => ipcRenderer.sendSync('show-message-sync', message),
  showConfirmSync: (message) => ipcRenderer.sendSync('show-confirm-sync', message)
});
