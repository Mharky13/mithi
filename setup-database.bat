@echo off
cls
echo ============================================
echo   MITHI - Database Setup
echo ============================================
echo.

REM Check if MySQL is running
tasklist | findstr mysqld >nul 2>&1
if errorlevel 1 (
    echo [ERROR] MySQL is not running!
    echo.
    echo Please start MySQL first:
    echo   Option 1: Open XAMPP Control Panel and click Start on MySQL
    echo   Option 2: Run: C:\xampp\mysql_start.bat
    echo.
    pause
    exit /b 1
)

echo [1/3] MySQL is running...
echo.

REM Test connection
echo [2/3] Testing MySQL connection...
C:\xampp\mysql\bin\mysql.exe -u root -e "SELECT 1" >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Cannot connect to MySQL as root with no password
    echo.
    echo If MySQL has a password, edit:
    echo   C:\NewMithi\mithi-app\backend-php\database.php
    echo.
    echo Change line:
    echo   $password = getenv('DB_PASSWORD') ?: '';
    echo To:
    echo   $password = getenv('DB_PASSWORD') ?: 'your_password_here';
    echo.
    pause
    exit /b 1
)

echo [2/3] MySQL connection OK
echo.

REM Create database and import schema
echo [3/3] Creating database and importing schema...
C:\xampp\mysql\bin\mysql.exe -u root -e "CREATE DATABASE IF NOT EXISTS mithi_db;"
C:\xampp\mysql\bin\mysql.exe -u root mithi_db < C:\NewMithi\mithi-app\config\e-commerce.sql

if errorlevel 1 (
    echo [ERROR] Failed to import schema
    echo.
    echo Check if the file exists:
    echo   C:\NewMithi\mithi-app\config\e-commerce.sql
    echo.
    pause
    exit /b 1
)

echo [3/3] Database setup complete!
echo.

REM Test final connection
C:\xampp\mysql\bin\mysql.exe -u root mithi_db -e "SHOW TABLES;" >nul 2>&1
if errorlevel 1 (
    echo [WARNING] Database created but tables may not exist
) else (
    echo ============================================
    echo   SUCCESS! Database is ready
    echo ============================================
)

echo.
echo You can now start the backend server:
echo   cd C:\NewMithi\mithi-app\backend-php
echo   php -S localhost:8000
echo.
pause
