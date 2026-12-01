@echo off
rem Double-click to start CineFlow AI. It opens in its own window; closing that window stops CineFlow.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install || goto :error
)
call npm run app
goto :eof
:error
echo.
echo Could not install dependencies. Make sure Node.js is installed.
pause
