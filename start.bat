@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul || (
  echo [Article2Video] Chua tim thay Node.js. Hay cai Node.js 20 tro len.
  pause
  exit /b 1
)
if not exist node_modules\ (
  echo [Article2Video] Dang cai dat thu vien...
  call npm.cmd install || exit /b 1
)
if not exist dist\index.html (
  echo [Article2Video] Dang build ung dung...
  call npm.cmd run build || exit /b 1
)
echo [Article2Video] Dang khoi dong...
node scripts\start-local.js
endlocal
