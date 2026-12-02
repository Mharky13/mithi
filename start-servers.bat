@echo off
cls
echo ============================================
echo   MITHI E-COMMERCE - Starting Servers
echo ============================================
echo.

REM Kill any existing PHP/Node processes
taskkill /f /im php.exe >nul 2>&1
taskkill /f /im node.exe >nul 2>&1
timeout /t 2 /nobreak >nul

REM Start PHP Backend Server
echo [1/2] Starting PHP Backend on http://localhost:8000
cd /d "%~dp0backend-php"
start /b cmd /c "php -S localhost:8000 2>&1"
timeout /t 3 /nobreak >nul

REM Test backend
echo [1/2] Testing backend...
curl -s http://localhost:8000/database.php >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Backend failed to start!
    echo Please check if PHP is installed: php --version
    pause
    exit /b 1
)
echo [1/2] Backend OK!
echo.

REM Start React Frontend
echo [2/2] Starting React Frontend on http://localhost:5173
cd /d "%~dp0"
start cmd /k "npm run dev"

echo.
echo ============================================
echo   Servers Started Successfully!
echo ============================================
echo.
echo   Backend:  http://localhost:8000
echo   Frontend: http://localhost:5173
echo.
echo   Press Ctrl+C in this window to stop backend
echo   Close the other window to stop frontend
echo ============================================
echo.

REM Keep backend running
php -S localhost:8000
