@echo off
cd /d "%~dp0"
echo Hardware requests will be enabled. A live run also requires limits.json and explicit confirmation.
python server.py --live
pause
