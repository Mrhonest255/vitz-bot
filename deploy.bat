@echo off
echo ==========================================
echo   VIF Bot Deployment - Choose TTS Mode
echo ==========================================
echo.
echo [1] FREE Mode (Self-hosted Piper TTS) - NO BILLS!
echo [2] PAID Mode (Gemini TTS) - Uses Google API credits
echo [3] AUTO Mode (Try Piper first, fallback to Gemini)
echo.
set /p choice="Chagua (1/2/3): "

if "%choice%"=="1" (
    echo Setting TTS_PROVIDER=piper
    set TTS_PROVIDER=piper
    echo Starting both TTS server and Bot...
    pm2 start ecosystem.config.js
    goto :done
)

if "%choice%"=="2" (
    echo Setting TTS_PROVIDER=gemini
    echo Starting Bot only (no local TTS needed)...
    set TTS_PROVIDER=gemini
    pm2 start ecosystem.config.js --only vif-bot
    goto :done
)

if "%choice%"=="3" (
    echo Setting TTS_PROVIDER=auto
    set TTS_PROVIDER=auto
    echo Starting both TTS server and Bot...
    pm2 start ecosystem.config.js
    goto :done
)

echo Invalid choice!
goto :eof

:done
echo.
echo ==========================================
echo   DEPLOYMENT COMPLETE!
echo ==========================================
pm2 list
echo.
echo Commands:
echo   pm2 logs vif-bot    - View bot logs
echo   pm2 logs vif-tts    - View TTS logs
echo   pm2 stop all        - Stop all
echo   pm2 restart all     - Restart all
echo ==========================================
pause
