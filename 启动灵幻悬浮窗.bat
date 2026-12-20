@echo off
setlocal
set ELECTRON_RUN_AS_NODE=
set NODE_OPTIONS=
cd /d "%~dp0"
if exist "node_modules\electron\dist\electron.exe" goto run
echo [错误] 未找到运行库 node_modules\electron\dist\electron.exe
echo.
echo 可能原因与解决：
echo   1. 这是「源码版」或只解压了一部分：请下载「便携版」并完整解压后再运行
echo   2. 用源码运行：请先在本目录打开命令行执行  npm install ，再双击启动
echo.
pause
exit /b 1
:run
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0
