@echo off
cd /d "%~dp0"
call git pull --ff-only || goto :fail
call npm run build || goto :fail
call pm2 restart wrl-toolreport || goto :fail
echo DEPLOY SUCCESSFUL
pause
exit /b 0
:fail
echo DEPLOY FAILED - read the error above
pause
exit /b 1