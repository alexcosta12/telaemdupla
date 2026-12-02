@echo off
setlocal
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 exit /b 1
cd /d "%~dp0"
cl /nologo /std:c++20 /EHsc /O2 /MT /utf-8 /DUNICODE /D_UNICODE check-audio.cpp /link /SUBSYSTEM:CONSOLE windowsapp.lib d3d11.lib dxgi.lib gdiplus.lib ole32.lib user32.lib gdi32.lib ws2_32.lib mmdevapi.lib
if errorlevel 1 exit /b 1
check-audio.exe
