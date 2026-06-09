@echo off
setlocal

cd /d "%~dp0"
set GIT_MASTER=1

echo.
echo WriteAI GitHub publish helper
echo =============================
echo.
echo 1. Open GitHub in your browser and create an EMPTY repository.
echo    Do not initialize it with README, .gitignore, or LICENSE.
echo 2. Copy the repository URL, for example:
echo    https://github.com/your-name/writeai.git
echo.

if not exist ".git" (
  echo ERROR: This folder is not a Git repository yet.
  echo Please ask the assistant to run git init and create the first commit before publishing.
  pause
  exit /b 1
)

git status --short
if errorlevel 1 goto git_error

echo.
set /p REMOTE_URL=Paste GitHub remote URL: 
if "%REMOTE_URL%"=="" (
  echo ERROR: Remote URL is empty.
  pause
  exit /b 1
)

git remote get-url origin >nul 2>nul
if errorlevel 1 (
  git remote add origin "%REMOTE_URL%"
) else (
  git remote set-url origin "%REMOTE_URL%"
)
if errorlevel 1 goto git_error

git branch -M main
if errorlevel 1 goto git_error

echo.
echo Pushing to GitHub...
git push -u origin main
if errorlevel 1 goto git_error

echo.
echo Done. WriteAI has been pushed to GitHub.
pause
exit /b 0

:git_error
echo.
echo Git command failed. Check the message above.
echo If GitHub asks you to sign in, complete the browser/device login and run this script again.
pause
exit /b 1
