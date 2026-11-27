@echo off
REM rust_oa launcher: release build + single-port server (http://localhost:12323)
REM Why vcvars: cc-rs could not locate MSVC headers on its own.
REM Why --release: debug builds pass /Z7 to cl.exe, which fails with D8050 in this environment.
chcp 65001 >nul
cd /d "%~dp0"
call "D:\env\vstools\VC\Auxiliary\Build\vcvars64.bat" >nul
python run.py backend --release
pause
