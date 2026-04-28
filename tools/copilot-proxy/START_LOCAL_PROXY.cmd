@echo off
setlocal

title Rumor Slice Lab AI - Local Copilot Proxy Wrapper

set "COPILOT_DIR=E:\gcli2api\copilot"
set "COPILOT_CMD=%COPILOT_DIR%\START_GEMINI_FLASH_API.cmd"

if not exist "%COPILOT_CMD%" (
  echo [ERROR] Local Copilot / Gemini Flash launcher not found:
  echo %COPILOT_CMD%
  echo.
  echo Please check E:\gcli2api\copilot or update this wrapper path.
  pause
  exit /b 1
)

echo Starting local Copilot / Gemini Flash proxy...
echo %COPILOT_CMD%
echo.

start "Copilot Gemini Flash API :4142" /D "%COPILOT_DIR%" "%COPILOT_CMD%"

echo Proxy launcher has been started in a separate window.
echo Expected OpenAI-compatible base URL:
echo http://127.0.0.1:4142/v1
echo.
pause

endlocal
