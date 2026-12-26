@echo off
chcp 65001 >nul
setlocal EnableExtensions

cd /d "%~dp0"

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker не найден. Установите Docker Desktop и запустите его.
  pause
  exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker установлен, но не запущен. Откройте Docker Desktop и дождитесь готовности.
  pause
  exit /b 1
)

if not exist "файл для лендинг2\.env" (
  echo Не найден файл файл для лендинг2\.env
  echo Скопируйте .env.example в .env и задайте ADMIN_PASSWORD.
  pause
  exit /b 1
)

echo Собираю и запускаю сайт в Docker...
docker compose up -d --build
if errorlevel 1 (
  echo Не удалось запустить контейнер.
  pause
  exit /b 1
)

echo.
echo Сайт:    http://localhost:3000
echo Админка: http://localhost:3000/admin
echo Данные:  файл для лендинг2\data
echo Остановить: docker compose down
echo.

start "" "http://localhost:3000"
pause
endlocal
