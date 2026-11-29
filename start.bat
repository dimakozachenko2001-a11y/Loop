@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
if "%PORT%"=="" set PORT=8000

rem --- Пошук Python (потрібен 3.11-3.13) ---
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo [ПОМИЛКА] Python не знайдено. Встановіть Python 3.12 з python.org ^(галочка "Add python.exe to PATH"^).
  pause
  exit /b 1
)

rem --- Віртуальне середовище і бібліотеки (лише перший раз) ---
if not exist ".venv\Scripts\python.exe" (
  echo Створюю віртуальне середовище...
  %PY% -m venv .venv
  if errorlevel 1 goto err
)
if not exist ".venv\installed.flag" (
  if exist "vendor\wheels\*.whl" (
    echo Встановлюю бібліотеки з папки vendor\wheels ^(без інтернету^)...
    ".venv\Scripts\python.exe" -m pip install --no-index --find-links vendor\wheels -r requirements.txt
  ) else (
    echo Встановлюю бібліотеки з інтернету...
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  )
  if errorlevel 1 goto err
  echo ok> ".venv\installed.flag"
)

echo.
echo ==========================================================
echo  Дашборд запущено. Відкрийте в браузері:
echo    на цьому комп'ютері:  http://localhost:%PORT%
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=*" %%b in ("%%a") do echo    з інших комп'ютерів:  http://%%b:%PORT%
echo  Зупинити: закрийте це вікно або натисніть Ctrl+C
echo ==========================================================
echo.
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port %PORT%
goto :eof

:err
echo.
echo [ПОМИЛКА] Не вдалося підготувати середовище. Подивіться повідомлення вище.
pause
exit /b 1
