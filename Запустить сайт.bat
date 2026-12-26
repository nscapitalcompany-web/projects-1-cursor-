@echo off
chcp 65001 >nul
setlocal EnableExtensions

cd /d "%~dp0файл для лендинг2"
if errorlevel 1 (
  echo Не удалось открыть папку сайта.
  echo Путь: "%~dp0файл для лендинг2"
  pause
  exit /b 1
)

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js не найден. Установите его с https://nodejs.org и запустите снова.
  pause
  exit /b 1
)

node -e "require('node:sqlite')" >nul 2>&1
if errorlevel 1 (
  echo Для базы SQLite нужен Node.js 22 или новее.
  echo Установите актуальный Node.js с https://nodejs.org и запустите снова.
  pause
  exit /b 1
)

if not exist "server.js" (
  echo Файл server.js не найден в папке сайта.
  pause
  exit /b 1
)

if not exist "node_modules\react\" (
  echo Устанавливаю зависимости...
  call npm install
  if errorlevel 1 (
    echo Ошибка установки зависимостей.
    pause
    exit /b 1
  )
)

echo Собираю React-интерфейс...
call npm run build
if errorlevel 1 (
  echo Ошибка сборки фронтенда.
  pause
  exit /b 1
)

REM Если порт 3000 занят — освобождаем его
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do (
  echo Порт 3000 занят процессом %%a — останавливаю...
  taskkill /F /PID %%a >nul 2>&1
)

timeout /t 1 /nobreak >nul

echo.
echo Сайт запускается...
echo Лендинг:  http://localhost:3000
echo Админка:  http://localhost:3000/admin
echo Пароль админки: значение ADMIN_PASSWORD из .env
echo Новые заказы также пишутся в файл для лендинг2\data\НОВЫЕ-ЗАКАЗЫ.txt
echo.
echo Не закрывайте это окно, пока пользуетесь сайтом.
echo.

start "" "http://localhost:3000"
node server.js
set ERR=%ERRORLEVEL%

echo.
if not "%ERR%"=="0" (
  echo Сайт остановился с ошибкой код %ERR%.
) else (
  echo Сайт остановлен.
)
pause
endlocal
