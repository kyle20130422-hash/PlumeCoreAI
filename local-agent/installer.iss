#define AppVersion "0.1.0"
#define AppName "PlumeCoreAI 本機執行端"

[Setup]
AppId={{A43F7B73-1D46-4E51-B6F4-06D23367D21A}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=PlumeCoreAI
DefaultDirName={localappdata}\Programs\PlumeCoreAI Local Agent
DefaultGroupName=PlumeCoreAI
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir=..\dist
OutputBaseFilename=PlumeCoreAI-Local-Agent-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\node.exe

[Tasks]
Name: "startup"; Description: "登入 Windows 時自動啟動本機執行端"; GroupDescription: "其他設定："; Flags: unchecked

[Files]
Source: "..\dist\agent\node.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\agent\agent.mjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\agent\dashboard.html"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\PlumeCoreAI 本機執行端測試頁"; Filename: "http://127.0.0.1:47321/"
Name: "{group}\啟動 PlumeCoreAI 本機執行端"; Filename: "{app}\node.exe"; Parameters: """{app}\agent.mjs"""; WorkingDir: "{app}"
Name: "{group}\解除安裝 PlumeCoreAI 本機執行端"; Filename: "{uninstallexe}"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "PlumeCoreAI Local Agent"; ValueType: string; ValueData: """{app}\node.exe"" ""{app}\agent.mjs"""; Tasks: startup; Flags: uninsdeletevalue

[Run]
Filename: "{app}\node.exe"; Parameters: """{app}\agent.mjs"""; WorkingDir: "{app}"; Flags: postinstall nowait runhidden
Filename: "http://127.0.0.1:47321/"; Description: "開啟本機執行端測試頁"; Flags: postinstall shellexec skipifsilent
