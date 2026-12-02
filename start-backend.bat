@echo off
echo Starting PHP Backend Server...
echo.
echo Backend will run at: http://localhost:8000
echo Press Ctrl+C to stop
echo.
cd /d "%~dp0backend-php"
php -S localhost:8000
pause
