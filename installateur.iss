; Installateur Windows de Trouvaille. Lancé par construire.bat, qui fournit Version.
#ifndef Version
  #error Lance construire.bat, ou passe /DVersion=X.Y.Z
#endif

[Setup]
AppId={{7C0B7A52-3E0D-4C57-9B1E-5B0E6D2F4A91}
AppName=Trouvaille
AppVersion={#Version}
AppVerName=Trouvaille
AppPublisher=mathisadv-cpu
AppPublisherURL=https://github.com/mathisadv-cpu/Trouvaille
; Dossier de l'utilisateur : pas de droits administrateur, et l'app peut se mettre à jour seule.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Trouvaille
DisableProgramGroupPage=yes
DisableDirPage=auto
OutputDir=dist
OutputBaseFilename=Trouvaille-Setup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Trouvaille.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
MinVersion=10.0

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\Trouvaille.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Trouvaille"; Filename: "{app}\Trouvaille.exe"
Name: "{autodesktop}\Trouvaille"; Filename: "{app}\Trouvaille.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Trouvaille.exe"; Description: "{cm:LaunchProgram,Trouvaille}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Restes possibles d'une mise à jour automatique
Type: files; Name: "{app}\Trouvaille.old"
Type: files; Name: "{app}\Trouvaille.tmp"

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data: String;
begin
  Data := ExpandConstant('{%USERPROFILE}\.trouvaille');
  if (CurUninstallStep = usPostUninstall) and DirExists(Data) then
    if SuppressibleMsgBox('Supprimer aussi tes réglages Trouvaille (compte GitHub, clé de ton IA) et la copie des skills retirés ?' + #13#10#13#10
        + 'Les skills installés pour Claude et Qwen restent en place.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(Data, True, True, True);
end;
