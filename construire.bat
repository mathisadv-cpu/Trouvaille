@echo off
cd /d "%~dp0"
py -m pip install -r requirements.txt pyinstaller || exit /b 1
py -m PyInstaller --noconfirm --onefile --windowed --name Trouvaille --icon icon.ico --add-data "web;web" app.py || exit /b 1

rem Installateur : demande Inno Setup 6 (https://jrsoftware.org/isinfo.php)
set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not exist "%ISCC%" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not exist "%ISCC%" echo Inno Setup 6 est introuvable, installateur non construit. & exit /b 1
for /f %%v in ('py -c "import core; print(core.VERSION)"') do set "VERSION=%%v"
"%ISCC%" /Qp /DVersion=%VERSION% installateur.iss
