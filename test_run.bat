@echo off
setlocal
pushd "%~dp0be"
if not defined GEMINI_API_KEY if not exist ".env" (
  echo GEMINI_API_KEY is missing. Add it to be/.env or set it before starting the backend.
  popd
  exit /b 1
)
npm.cmd run dev
set "exit_code=%ERRORLEVEL%"
popd
exit /b %exit_code%
