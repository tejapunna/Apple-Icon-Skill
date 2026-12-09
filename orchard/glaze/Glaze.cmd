@echo off
rem Opens Glaze in its own window using Microsoft Edge or Google Chrome.
rem Nothing is installed and nothing leaves this computer.
setlocal
set "APP=%~dp0Glaze.html"
set "URL=file:///%APP:\=/%"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if exist "%EDGE%" goto edge
if exist "%CHROME%" goto chrome
start "" "%APP%"
goto :eof
:edge
start "" "%EDGE%" --app="%URL%" --window-size=1440,900
goto :eof
:chrome
start "" "%CHROME%" --app="%URL%" --window-size=1440,900
