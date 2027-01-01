@echo off
setlocal EnableExtensions EnableDelayedExpansion

REM ============================================================================
REM NEXUS Schema - Backend Python Virtual Environment Setup & Sync Script
REM ============================================================================
REM Usage:
REM   setup_venv.bat                   Create/activate .venv, sync requirements,
REM                                    check .env, clean __pycache__, verify app
REM   setup_venv.bat --rebuild         Delete and cleanly recreate .venv first
REM   setup_venv.bat --start           Also launch FastAPI Uvicorn after setup
REM   setup_venv.bat --non-interactive Never pause at exit (used by Vite UI)
REM ============================================================================

cd /d "%~dp0"

set "REBUILD=0"
set "START_SERVER=0"
set "NON_INTERACTIVE=0"

:parse_args
if "%~1"=="" goto :args_done
if /i "%~1"=="--rebuild" (
    set "REBUILD=1"
) else if /i "%~1"=="--start" (
    set "START_SERVER=1"
) else if /i "%~1"=="--non-interactive" (
    set "NON_INTERACTIVE=1"
) else (
    echo [WARN] Ignoring unrecognized option: %~1
)
shift
goto :parse_args

:args_done
echo ============================================================================
echo  NEXUS Backend Virtual Environment Setup ^& Sync
echo  Working Directory: %CD%
echo ============================================================================
echo.

REM ----------------------------------------------------------------------------
REM [1/6] Locate system Python and ensure .venv exists
REM ----------------------------------------------------------------------------
echo [1/6] Checking Python installation and .venv...

set "PYTHON_CMD="
python --version >nul 2>&1
if !ERRORLEVEL! equ 0 (
    set "PYTHON_CMD=python"
) else (
    py -3 --version >nul 2>&1
    if !ERRORLEVEL! equ 0 (
        set "PYTHON_CMD=py -3"
    )
)

if "%REBUILD%"=="1" (
    if exist ".venv" (
        echo [INFO] --rebuild requested: removing existing .venv directory...
        rmdir /s /q ".venv"
        if exist ".venv" (
            echo [ERROR] Could not remove .venv. Stop any running backend/Python processes and try again.
            goto :fail
        )
        echo [OK] Existing .venv removed.
    )
)

if not exist ".venv\Scripts\python.exe" (
    if "%PYTHON_CMD%"=="" (
        echo [ERROR] Python 3.11+ was not found on PATH. Install Python and try again.
        goto :fail
    )
    echo [INFO] Creating virtual environment at backend\.venv using %PYTHON_CMD%...
    %PYTHON_CMD% -m venv ".venv"
    if !ERRORLEVEL! neq 0 (
        echo [ERROR] Failed to create virtual environment at backend\.venv.
        goto :fail
    )
    echo [OK] Virtual environment created.
) else (
    echo [OK] Existing virtual environment found at backend\.venv.
)
echo.

REM ----------------------------------------------------------------------------
REM [2/6] Activate virtual environment
REM ----------------------------------------------------------------------------
echo [2/6] Activating virtual environment...
if not exist ".venv\Scripts\activate.bat" (
    echo [ERROR] .venv\Scripts\activate.bat is missing. Run with --rebuild to repair .venv.
    goto :fail
)
call ".venv\Scripts\activate.bat"
if !ERRORLEVEL! neq 0 (
    echo [ERROR] Failed to activate .venv.
    goto :fail
)
".venv\Scripts\python.exe" --version
if !ERRORLEVEL! neq 0 (
    echo [ERROR] .venv Python executable is not responding. Run with --rebuild to repair .venv.
    goto :fail
)
echo [OK] Virtual environment activated.
echo.

REM ----------------------------------------------------------------------------
REM [3/6] Upgrade pip and install/sync requirements.txt
REM ----------------------------------------------------------------------------
echo [3/6] Installing and syncing dependencies from requirements.txt...
if not exist "requirements.txt" (
    echo [ERROR] backend\requirements.txt not found.
    goto :fail
)
".venv\Scripts\python.exe" -m pip install --upgrade pip --disable-pip-version-check
if !ERRORLEVEL! neq 0 (
    echo [WARN] pip self-upgrade returned a non-zero exit code; continuing with current pip...
)
".venv\Scripts\python.exe" -m pip install -r "requirements.txt" --disable-pip-version-check
if !ERRORLEVEL! neq 0 (
    echo [ERROR] Failed to install dependencies from requirements.txt.
    goto :fail
)

REM Record SHA-256 hash of requirements.txt so the UI knows dependencies are up to date
".venv\Scripts\python.exe" -c "import hashlib, pathlib; p = pathlib.Path('requirements.txt'); h = hashlib.sha256(p.read_bytes()).hexdigest(); pathlib.Path('.venv/.requirements.sha256').write_text(h, encoding='utf-8'); print('[OK] Recorded requirements sync stamp:', h[:12])"
if !ERRORLEVEL! neq 0 (
    echo [WARN] Could not write .requirements.sha256 stamp file.
)
echo.

REM ----------------------------------------------------------------------------
REM [4/6] Check backend/.env configuration file
REM ----------------------------------------------------------------------------
echo [4/6] Checking backend/.env configuration...
if not exist ".env" (
    if exist ".env.example" (
        copy /y ".env.example" ".env" >nul
        echo [WARN] Created backend\.env from .env.example. Fill in real credentials before running migrations.
    ) else (
        echo [WARN] backend\.env and .env.example are both missing.
    )
) else (
    echo [OK] backend\.env already exists - left unchanged.
)
echo.

REM ----------------------------------------------------------------------------
REM [5/6] Clear stale Python bytecode caches (__pycache__)
REM ----------------------------------------------------------------------------
echo [5/6] Clearing stale __pycache__ directories under backend\app...
if exist "app" (
    for /d /r "app" %%D in (__pycache__) do (
        if exist "%%D" (
            rmdir /s /q "%%D" >nul 2>&1
        )
    )
)
echo [OK] Bytecode caches cleared.
echo.

REM ----------------------------------------------------------------------------
REM [6/6] Compile & FastAPI app import verification
REM ----------------------------------------------------------------------------
echo [6/6] Verifying Python syntax and FastAPI app import...
".venv\Scripts\python.exe" -m compileall -q app
if !ERRORLEVEL! neq 0 (
    echo [ERROR] Python syntax compilation failed in backend\app.
    goto :fail
)
".venv\Scripts\python.exe" -c "from app.main import app; print('[OK] Verified FastAPI application:', app.title)"
if !ERRORLEVEL! neq 0 (
    echo [ERROR] FastAPI app import failed. Check missing packages or backend\.env settings.
    goto :fail
)
echo.

echo ============================================================================
echo  SUCCESS: Backend .venv is active, synced, and verified.
echo ============================================================================

if "%START_SERVER%"=="1" (
    echo.
    echo [INFO] Starting FastAPI Uvicorn server on http://0.0.0.0:8000 ...
    ".venv\Scripts\python.exe" -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
    exit /b !ERRORLEVEL!
)

goto :done_ok

:fail
echo.
echo ============================================================================
echo  FAILED: Backend .venv setup encountered an error. Review the logs above.
echo ============================================================================
if "%NON_INTERACTIVE%"=="0" (
    set "LAUNCH_CMD=!CMDCMDLINE!"
    if /i not "!LAUNCH_CMD!"=="!LAUNCH_CMD:/c=!" pause
)
exit /b 1

:done_ok
if "%NON_INTERACTIVE%"=="0" (
    set "LAUNCH_CMD=!CMDCMDLINE!"
    if /i not "!LAUNCH_CMD!"=="!LAUNCH_CMD:/c=!" pause
)
exit /b 0
