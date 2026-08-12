@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if not exist "node.exe" (
  echo 缺少便携版 Node 运行时，请重新解压完整压缩包。
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo 缺少网页构建文件，请重新解压完整压缩包。
  pause
  exit /b 1
)

if not defined PORT set "PORT=8787"
set "SWAN_URL=http://127.0.0.1:%PORT%/"
if not defined SWAN_SKIP_BROWSER start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Milliseconds 900; Start-Process '%SWAN_URL%'"
echo 天鹅智配 Agent 正在启动：%SWAN_URL%
echo 请保持此窗口开启；演示结束后按 Ctrl+C 停止服务。
echo.
"%~dp0node.exe" "%~dp0server\index.mjs"

echo.
echo 服务已经停止。按任意键关闭窗口。
pause >nul
