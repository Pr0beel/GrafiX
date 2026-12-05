#define AppName "GrafiX"
; build-release.ps1 passes /DAppVersion from package.json.
#ifndef AppVersion
#define AppVersion "0.8.0"
#endif
#define AppPublisher "Pr0beel"
#define AppExecutable "GrafiX.exe"

[Setup]
; Same AppId as before the rename, so an existing install is upgraded in place.
AppId={{2B82E8DB-FF87-48A0-A92E-79FFB52EB97F}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\GrafiX
DefaultGroupName=GrafiX
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\build
OutputBaseFilename=GrafiX-Setup-win-x64
SetupIconFile=..\app-icon.ico
UninstallDisplayIcon={app}\{#AppExecutable}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Files]
Source: "..\build\GrafiX-win-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; Left over from versions published under the old name.
Type: files; Name: "{app}\OpenHand.exe"
Type: files; Name: "{group}\OpenHand.lnk"
Type: files; Name: "{userdesktop}\OpenHand.lnk"

[Icons]
Name: "{group}\GrafiX"; Filename: "{app}\{#AppExecutable}"
Name: "{userdesktop}\GrafiX"; Filename: "{app}\{#AppExecutable}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Создать ярлык на рабочем столе"; GroupDescription: "Ярлыки:"

[Registry]
; File associations registered under the old name.
Root: HKCU; Subkey: "Software\Classes\OpenHand.GCode"; ValueType: none; Flags: deletekey
Root: HKCU; Subkey: "Software\Classes\Applications\OpenHand.exe"; ValueType: none; Flags: deletekey
Root: HKCU; Subkey: "Software\Classes\.gcode\OpenWithProgids"; ValueType: none; ValueName: "OpenHand.GCode"; Flags: deletevalue
Root: HKCU; Subkey: "Software\Classes\.nc\OpenWithProgids"; ValueType: none; ValueName: "OpenHand.GCode"; Flags: deletevalue
Root: HKCU; Subkey: "Software\Classes\.tap\OpenWithProgids"; ValueType: none; ValueName: "OpenHand.GCode"; Flags: deletevalue

Root: HKCU; Subkey: "Software\Classes\GrafiX.GCode"; ValueType: string; ValueData: "GrafiX G-code"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\GrafiX.GCode\DefaultIcon"; ValueType: string; ValueData: """{app}\{#AppExecutable}"",0"
Root: HKCU; Subkey: "Software\Classes\GrafiX.GCode\shell\open\command"; ValueType: string; ValueData: """{app}\{#AppExecutable}"" ""%1"""
Root: HKCU; Subkey: "Software\Classes\.gcode\OpenWithProgids"; ValueType: none; ValueName: "GrafiX.GCode"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\.nc\OpenWithProgids"; ValueType: none; ValueName: "GrafiX.GCode"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\.tap\OpenWithProgids"; ValueType: none; ValueName: "GrafiX.GCode"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\Applications\GrafiX.exe\SupportedTypes"; ValueType: string; ValueName: ".gcode"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\Applications\GrafiX.exe\SupportedTypes"; ValueType: string; ValueName: ".nc"; ValueData: ""; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Classes\Applications\GrafiX.exe\SupportedTypes"; ValueType: string; ValueName: ".tap"; ValueData: ""; Flags: uninsdeletevalue

[Run]
Filename: "{app}\{#AppExecutable}"; Description: "Запустить GrafiX"; Flags: nowait postinstall skipifsilent
