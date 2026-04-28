@echo off
setlocal

title Rumor Slice Lab AI - Start All

set "PROJECT_DIR=%~dp0"
if not defined COPILOT_DIR set "COPILOT_DIR=E:\gcli2api\copilot"
if not defined COPILOT_CMD set "COPILOT_CMD=%COPILOT_DIR%\START_GEMINI_FLASH_API.cmd"
if not defined OPENAI_COMPATIBLE_BASE_URL set "OPENAI_COMPATIBLE_BASE_URL=http://127.0.0.1:4142/v1"
if not defined OPENAI_COMPATIBLE_MODEL set "OPENAI_COMPATIBLE_MODEL=gemini-3-flash-preview"
if not defined OPENAI_COMPATIBLE_API_KEY set "OPENAI_COMPATIBLE_API_KEY=anything"
set "PORT=4173"

if not "%~1"=="" (
  set "PORT=%~1"
)

if not exist "%COPILOT_CMD%" (
  echo [ERROR] Copilot launcher not found:
  echo %COPILOT_CMD%
  echo.
  echo You can set COPILOT_DIR or COPILOT_CMD before running START_ALL.cmd.
  echo Example:
  echo   set COPILOT_DIR=D:\path\to\copilot
  echo   set COPILOT_CMD=D:\path\to\START_GEMINI_FLASH_API.cmd
  echo.
  echo If you do not have a local proxy, run START_MOCK.cmd instead.
  pause
  exit /b 1
)

if not exist "%PROJECT_DIR%server.mjs" (
  echo [ERROR] server.mjs not found in:
  echo %PROJECT_DIR%
  pause
  exit /b 1
)

echo.
echo [1/5] Starting local Copilot / Gemini Flash proxy...
echo       %COPILOT_CMD%
start "Copilot Gemini Flash API :4142" /D "%COPILOT_DIR%" "%COPILOT_CMD%"

echo.
echo [2/5] Configuring project providers...
set "LLM_PROVIDER=openai_compatible"
set "MULTIMODAL_PROVIDER=openai_compatible"
set "PORT=%PORT%"

echo       LLM_PROVIDER=%LLM_PROVIDER%
echo       MULTIMODAL_PROVIDER=%MULTIMODAL_PROVIDER%
echo       OPENAI_COMPATIBLE_BASE_URL=%OPENAI_COMPATIBLE_BASE_URL%
echo       OPENAI_COMPATIBLE_MODEL=%OPENAI_COMPATIBLE_MODEL%
echo       API key configured: yes ^(value is not printed^)
echo       PORT=%PORT%

echo.
echo [3/5] Starting Rumor Slice Lab AI dev server...
start "Rumor Slice Lab AI :%PORT%" /D "%PROJECT_DIR%" cmd /k "npm.cmd run dev"

echo.
echo [4/5] Waiting for Rumor Slice Lab AI at http://127.0.0.1:%PORT%/ ...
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
echo [5/5] Opening browser...
echo       http://localhost:%PORT%
start "" "http://localhost:%PORT%"
echo.
echo Rumor Slice Lab AI started. Text LLM and multimodal providers are configured for the local OpenAI-compatible proxy.
echo Image input support still depends on /api/multimodal/diagnostics and may return image_payload_unsupported.
endlocal
exit /b 0

:SERVER_TIMEOUT
echo.
echo [ERROR] Dev server did not become reachable within 30 seconds.
echo         Check the "Rumor Slice Lab AI :%PORT%" window for errors.
echo         Expected URL: http://127.0.0.1:%PORT%/
pause
endlocal
exit /b 1
