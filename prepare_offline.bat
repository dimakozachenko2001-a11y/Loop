@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Запускати ОДИН раз на комп'ютері з інтернетом і тією ж версією Python, що й на цільовому.
rem Завантажує всі бібліотеки в vendor\wheels; потім папку проєкту можна копіювати на ПК без інтернету.
set "PY=py -3"
where py >nul 2>nul || set "PY=python"
%PY% -m pip download -r requirements.txt -d vendor\wheels
if errorlevel 1 (
  echo [ПОМИЛКА] Не вдалося завантажити бібліотеки.
  pause
  exit /b 1
)
echo Готово: бібліотеки в vendor\wheels
pause
