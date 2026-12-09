@echo off
cd "D:\NISHTHA\BOLT PROJECT\bolt.newer"

:: Remove any existing .git inside bolt.newer
if exist .git rmdir /s /q .git

:: Initialize fresh git repository inside bolt.newer
git init

:: Configure author identity
git config user.name "nishthaPachchigar"
git config user.email "nishtha.dp@gmail.com"

:: Add all project files except node_modules and .env related files
git add .
git reset HEAD node_modules 2>/dev/null || true
git reset HEAD .env 2>/dev/null || true
git reset HEAD .env.example 2>/dev/null || true

:: Commit with the intended author
git commit -m "initial commit"

:: Set the remote origin
git remote remove origin 2>/dev/null || true
git remote add origin https://github.com/nishthaPachchigar/bolt_project.git

:: Push to GitHub
git push -u origin main

echo.
echo ============================
echo Git operations complete!
echo ============================
pause