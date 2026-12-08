@echo off
title MaxTech UK Command Center
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(parseInt(process.versions.node)>=20?0:1)"
if errorlevel 1 goto oldnode
if exist node_modules goto run
echo First run: installing packages. This takes about a minute.
call npm install --no-audit --no-fund
if errorlevel 1 goto npmfail
:run
echo.
echo Dashboard will open at http://localhost:3000 in a few seconds.
echo Keep this window open. Close it to stop the dashboard.
echo.
start "" /b cmd /c "timeout /t 9 /nobreak >nul & start http://localhost:3000"
call npm run dev
echo.
echo The dashboard stopped. Read the message above. If port 3000 is busy, close the other program or edit the port in package.json.
pause
exit /b 0
:nonode
echo Node.js is not installed. Install the LTS version from https://nodejs.org , then double-click this file again.
pause
exit /b 1
:oldnode
echo Your Node.js is too old. Install the current LTS from https://nodejs.org , then double-click this file again.
node -v
pause
exit /b 1
:npmfail
echo npm install failed. Check your internet connection and try again. Copy the red text above to Claude if it keeps failing.
pause
exit /b 1
