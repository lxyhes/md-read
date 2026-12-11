@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo 墨阅桌面端打包器
echo 项目目录：%CD%
echo.

where node >nul 2>&1 || goto :missing_node
where npm >nul 2>&1 || goto :missing_node
where cargo >nul 2>&1 || goto :missing_rust

echo 正在按 package-lock.json 安装/修复项目依赖...
echo 采用不清空 node_modules 的方式，避免 Windows 文件占用导致 EPERM。
call npm.cmd install --prefer-offline --no-audit --no-fund
if errorlevel 1 goto :failed

:dependencies_ready
if not exist "node_modules\.bin\tauri.cmd" goto :missing_tauri

echo 正在校验 Tauri CLI...
call npm.cmd run tauri -- --version
if errorlevel 1 goto :missing_tauri

echo 正在生成 Windows .exe，请勿关闭此窗口...
call npm.cmd run package:windows
if errorlevel 1 goto :failed

set "OUTPUT_DIR=%~dp0src-tauri\target\release\bundle\nsis"
echo.
echo 打包成功，产物目录：%OUTPUT_DIR%
if exist "%OUTPUT_DIR%" start "" explorer "%OUTPUT_DIR%"
pause
exit /b 0

:missing_node
echo 错误：未找到 Node.js/npm，请先安装 Node.js 20+。
goto :failed

:missing_rust
echo 错误：未找到 Rust/cargo，请先安装 Rust stable。
goto :failed

:missing_tauri
echo 错误：Tauri CLI 未安装完整，未继续打包。
echo 请关闭占用 node_modules 的程序后重新运行此脚本。
goto :failed

:failed
echo.
echo 打包失败，请查看上方错误信息。
pause
exit /b 1
