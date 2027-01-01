#ifndef AppVersion
  #define AppVersion "1.1.8"
#endif
#ifndef StageDir
  #error StageDir must point to the staged Windows application
#endif
#ifndef OutputDir
  #error OutputDir must point to the artifact directory
#endif

[Setup]
AppId=TelegramDriveForVPNsDesktop
AppName=Telegram Drive
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\Telegram Drive
DefaultGroupName=Telegram Drive
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=TelegramDrive-{#AppVersion}-windows-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile={#StageDir}\logo.ico
UninstallDisplayIcon={app}\logo.ico
CloseApplications=yes
RestartApplications=no

[Files]
Source: "{#StageDir}\TelegramDrive.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\logo.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StageDir}\README.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Telegram Drive"; Filename: "{app}\TelegramDrive.exe"; Parameters: "--desktop"; WorkingDir: "{app}"; IconFilename: "{app}\logo.ico"
Name: "{autodesktop}\Telegram Drive"; Filename: "{app}\TelegramDrive.exe"; Parameters: "--desktop"; WorkingDir: "{app}"; IconFilename: "{app}\logo.ico"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Run]
Filename: "{app}\TelegramDrive.exe"; Parameters: "--desktop"; WorkingDir: "{app}"; Description: "Launch Telegram Drive"; Flags: nowait postinstall skipifsilent
