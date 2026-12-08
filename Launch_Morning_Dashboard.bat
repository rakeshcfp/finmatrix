@echo off
title Finmatrix Morning Command Center (Local-Only)
cd /d c:\Antigravity\finmatrix
echo Starting Finmatrix Private Morning Dashboard on http://127.0.0.1:4311 ...
node scripts/build-morning-dashboard.mjs
node scripts/morning-server.mjs
if %ERRORLEVEL% NEQ 0 pause

