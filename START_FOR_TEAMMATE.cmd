@echo off
setlocal

title Rumor Slice Lab AI - Start for Teammate

set "PROJECT_DIR=%~dp0"
set "PORT=4173"

if not "%~1"=="" (
  set "PORT=%~1"
)

if not exist "%PROJECT_DIR%START_MOCK.cmd" (
  echo [ERROR] START_MOCK.cmd not found in:
  echo %PROJECT_DIR%
  pause
  exit /b 1
)

echo.
echo Rumor Slice Lab AI teammate startup
echo This launches the mock demo and does not require any API key or local Copilot/Gemini proxy.
echo.
echo [1/2] Checking local environment...
pushd "%PROJECT_DIR%" >nul
npm.cmd run setup:check
if not "%ERRORLEVEL%"=="0" (
  echo.
  echo [ERROR] Environment check failed. Please install Node.js 22+ and Edge/Chrome, then try again.
  popd >nul
  pause
  exit /b 1
)
popd >nul

echo.
echo [2/2] Starting mock demo with START_MOCK.cmd...
call "%PROJECT_DIR%START_MOCK.cmd" %PORT%

endlocal
