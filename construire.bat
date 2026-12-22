@echo off
cd /d "%~dp0"
py -m pip install -r requirements.txt pyinstaller || exit /b 1
py -m PyInstaller --noconfirm --onefile --windowed --name Trouvaille --icon icon.ico --add-data "web;web" app.py
