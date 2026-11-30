@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing website dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo npm install failed. Check the output above.
    pause
    exit /b 1
  )
)

curl -s --max-time 2 http://127.0.0.1:5555/api/v1/health >nul 2>&1
if errorlevel 1 (
  echo.
  echo Note: the local Nexium backend is not running on port 5555.
  echo Start the Nexium launcher first if you want live players, leaderboard and Discord sign-in.
  echo.
)

echo Starting the Nexium website at http://127.0.0.1:5173
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:5173"
call npm run dev
pause
