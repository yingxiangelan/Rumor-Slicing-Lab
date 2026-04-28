@echo off
setlocal

title Rumor Slice Lab AI - Mock Demo

set "PROJECT_DIR=%~dp0"
set "PORT=4173"

if not "%~1"=="" (
  set "PORT=%~1"
)

if not exist "%PROJECT_DIR%server.mjs" (
  echo [ERROR] server.mjs not found in:
  echo %PROJECT_DIR%
  pause
  exit /b 1
)

echo.
echo Starting Rumor Slice Lab AI in mock mode...
set "LLM_PROVIDER=mock"
set "MULTIMODAL_PROVIDER=mock"
set "PORT=%PORT%"

echo       LLM_PROVIDER=%LLM_PROVIDER%
echo       MULTIMODAL_PROVIDER=%MULTIMODAL_PROVIDER%
echo       PORT=%PORT%
echo       This mode does not require a local Copilot/Gemini proxy.

echo.
echo Starting dev server...
start "Rumor Slice Lab AI Mock :%PORT%" /D "%PROJECT_DIR%" cmd /k "npm.cmd run dev"

echo.
echo Waiting for Rumor Slice Lab AI at http://127.0.0.1:%PORT%/ ...
set /a WAIT_COUNT=0

:WAIT_SERVER
set /a WAIT_COUNT+=1
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%PORT%/' -TimeoutSec 2; if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500) { exit 0 } } catch { exit 1 }"
if "%ERRORLEVEL%"=="0" goto SERVER_READY
if %WAIT_COUNT% GEQ 30 goto SERVER_TIMEOUT
timeout /t 1 /nobreak >nul
goto WAIT_SERVER

:SERVER_READY
echo.
echo Opening browser:
echo       http://localhost:%PORT%
start "" "http://localhost:%PORT%"
echo.
echo Mock demo started. AI outputs are local mock results, not real model calls.
endlocal
exit /b 0

:SERVER_TIMEOUT
echo.
echo [ERROR] Dev server did not become reachable within 30 seconds.
echo         Check the "Rumor Slice Lab AI Mock :%PORT%" window for errors.
echo         Expected URL: http://127.0.0.1:%PORT%/
pause
endlocal
exit /b 1
