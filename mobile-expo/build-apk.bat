@echo off
setlocal EnableExtensions
title HYPERBOOST Finance - Auto Build APK Android (1-Klik)

cd /d "%~dp0"

echo ============================================================
echo   HYPERBOOST FINANCE - AUTO BUILD APK LOKAL (1x KLIK)
echo ============================================================
echo.

rem 1. Pastikan Node.js & npm tersedia
where node >nul 2>&1
if errorlevel 1 (
  echo [GAGAL] Node.js belum terpasang di komputer ini.
  echo Silakan install Node.js LTS dari: https://nodejs.org
  pause
  exit /b 1
)

rem 2. Peringatan jika path mengandung tanda kurung (tidak menghentikan script)
set "CUR_DIR=%cd%"
echo "%CUR_DIR%" | findstr /r "[()]" >nul 2>&1
if errorlevel 1 goto PATH_OK
echo [INFO] Folder mengandung tanda kurung: "%CUR_DIR%"
echo        Script tetap berjalan otomatis ^(jika Gradle bermasalah, pindah ke C:\mobile-expo^).
echo.
:PATH_OK

rem 3. Auto-deteksi JDK 17 (prioritas utama untuk Expo SDK 51 / Gradle 8.8)
echo [1/6] Memeriksa JDK 17...
call :FIND_JDK
if defined BUILD_JAVA_HOME goto JDK_OK

echo [INFO] JDK 17 belum ditemukan. Mencoba install otomatis via winget...
where winget >nul 2>&1
if errorlevel 1 goto JDK_MISSING
winget install --id EclipseAdoptium.Temurin.17.JDK -e --accept-package-agreements --accept-source-agreements
call :FIND_JDK
if defined BUILD_JAVA_HOME goto JDK_OK

:JDK_MISSING
echo.
echo [GAGAL] JDK 17 tidak ditemukan / gagal terpasang otomatis.
echo Silakan install JDK 17 dari: https://adoptium.net/temurin/releases/?version=17
echo lalu klik 2x build-apk.bat lagi.
pause
exit /b 1

:JDK_OK
set "JAVA_HOME=%BUILD_JAVA_HOME%"
set "PATH=%BUILD_JAVA_HOME%\bin;%PATH%"
echo [OK] JDK %BUILD_JAVA_MAJOR%: "%BUILD_JAVA_HOME%"

rem 4. Auto-deteksi Android SDK
echo [2/6] Memeriksa Android SDK...
set "DETECTED_SDK="
if defined ANDROID_HOME if exist "%ANDROID_HOME%\platforms" set "DETECTED_SDK=%ANDROID_HOME%"
if not defined DETECTED_SDK if defined ANDROID_SDK_ROOT if exist "%ANDROID_SDK_ROOT%\platforms" set "DETECTED_SDK=%ANDROID_SDK_ROOT%"
if not defined DETECTED_SDK if exist "%LOCALAPPDATA%\Android\Sdk\platforms" set "DETECTED_SDK=%LOCALAPPDATA%\Android\Sdk"
if not defined DETECTED_SDK if exist "C:\Android\Sdk\platforms" set "DETECTED_SDK=C:\Android\Sdk"
if not defined DETECTED_SDK if exist "%USERPROFILE%\AppData\Local\Android\Sdk\platforms" set "DETECTED_SDK=%USERPROFILE%\AppData\Local\Android\Sdk"

if not defined DETECTED_SDK (
  echo.
  echo [GAGAL] Android SDK tidak ditemukan.
  echo Pasang Android Studio dengan SDK Platform 34 & Build-Tools 34.0.0.
  echo Atau gunakan Cloud Build: npx eas-cli build -p android --profile preview
  pause
  exit /b 1
)

set "ANDROID_HOME=%DETECTED_SDK%"
set "ANDROID_SDK_ROOT=%DETECTED_SDK%"
echo [OK] ANDROID_HOME: "%ANDROID_HOME%"

rem 5. Periksa & sinkronkan dependency Expo SDK 51 (hapus otomatis jika ada versi SDK 52+ seperti expo-font 13+/14+)
echo.
echo [3/6] Memeriksa keselarasan paket Expo SDK 51...
node check-sdk51.js
if not errorlevel 1 goto DEPS_OK

echo [INFO] Membersihkan cache modul lama dan memasang ulang versi SDK 51...
node check-sdk51.js --clean
if errorlevel 1 (
  echo [GAGAL] Gagal membersihkan node_modules lama. Tutup VSCode/terminal lain lalu ulangi.
  pause
  exit /b 1
)

call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [INFO] Mencoba ulang npm install dengan --legacy-peer-deps...
  call npm install --legacy-peer-deps --no-audit --no-fund
  if errorlevel 1 (
    echo [GAGAL] npm install gagal. Periksa koneksi internet Anda.
    pause
    exit /b 1
  )
)

node check-sdk51.js
if errorlevel 1 (
  echo [GAGAL] Masih ada paket yang tidak cocok dengan Expo SDK 51.
  echo         Hapus folder node_modules & package-lock.json manual lalu ulangi.
  pause
  exit /b 1
)

:DEPS_OK

rem 6. Generate ulang project native Android bersih
echo.
echo [4/6] Menyiapkan project native Android ^(expo prebuild^)...
call npx expo prebuild --platform android --clean --no-install
if errorlevel 1 (
  echo [INFO] Mencoba ulang prebuild tanpa flag --no-install...
  call npx expo prebuild --platform android --clean
  if errorlevel 1 (
    echo [GAGAL] expo prebuild gagal.
    pause
    exit /b 1
  )
)

rem 7. Tulis local.properties & gradle.properties (SDK 34 + JDK 17 + RAM 2GB)
echo.
echo [5/6] Mengonfigurasi Gradle ^(SDK 34 + JDK %BUILD_JAVA_MAJOR%^)...
node check-sdk51.js --patch-gradle
if errorlevel 1 (
  echo [GAGAL] Gagal menulis konfigurasi Gradle.
  pause
  exit /b 1
)

rem 8. Build APK Release lokal
echo.
echo [6/6] Memulai compile APK Release... ^(mohon tunggu beberapa menit^)
pushd android
call gradlew.bat --stop >nul 2>&1
call gradlew.bat assembleRelease --console=plain
set "RC=%ERRORLEVEL%"
popd

set "APK_PATH=%cd%\android\app\build\outputs\apk\release\app-release.apk"
if exist "%APK_PATH%" goto BUILD_SUCCESS

echo.
echo ============================================================
echo [GAGAL] Build APK Release gagal ^(kode keluar: %RC%^).
echo Menyimpan log error lengkap ke build-error.log...
pushd android
call gradlew.bat assembleRelease --console=plain > "..\build-error.log" 2>&1
popd
echo ------------------------------------------------------------
findstr /n /i /c:"FAILURE:" /c:"What went wrong:" /c:"Could not" /c:"Plugin [" /c:"not found" "build-error.log"
echo ------------------------------------------------------------
echo Log lengkap: "%cd%\build-error.log"
echo ============================================================
pause
exit /b 1

:BUILD_SUCCESS
echo.
echo ============================================================
echo [SUKSES] APK ANDROID BERHASIL DIBUAT!
echo File APK:
echo   "%APK_PATH%"
echo ============================================================
explorer.exe /select,"%APK_PATH%"
pause
exit /b 0

rem ============================================================
rem  Subroutine pencarian JDK (Prioritas 1: JDK 17, Prioritas 2: JDK 18-21)
rem ============================================================
:FIND_JDK
set "BUILD_JAVA_HOME="
set "BUILD_JAVA_MAJOR="

if defined JAVA_HOME call :CHECK_JAVA_EXACT "%JAVA_HOME%" 17
if not defined BUILD_JAVA_HOME call :CHECK_JAVA_ON_PATH_EXACT 17
if not defined BUILD_JAVA_HOME call :CHECK_JAVA_EXACT "C:\Program Files\Android\Android Studio\jbr" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Java\jdk-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Microsoft\jdk-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Amazon Corretto\jdk17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Zulu\zulu-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("%LOCALAPPDATA%\Programs\Eclipse Adoptium\jdk-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\temurin-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\corretto-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\jbr-17*") do call :CHECK_JAVA_EXACT "%%~fD" 17

if defined BUILD_JAVA_HOME exit /b 0
if defined JAVA_HOME call :CHECK_JAVA_HOME "%JAVA_HOME%"
if not defined BUILD_JAVA_HOME call :CHECK_JAVA_ON_PATH
if not defined BUILD_JAVA_HOME call :CHECK_JAVA_HOME "C:\Program Files\Android\Android Studio\jbr"
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Java\jdk-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Microsoft\jdk-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Amazon Corretto\jdk21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("C:\Program Files\Zulu\zulu-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("%LOCALAPPDATA%\Programs\Eclipse Adoptium\jdk-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\temurin-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\corretto-21*") do call :CHECK_JAVA_HOME "%%~fD"
if not defined BUILD_JAVA_HOME for /d %%D in ("%USERPROFILE%\.jdks\jbr-21*") do call :CHECK_JAVA_HOME "%%~fD"
exit /b 0

:CHECK_JAVA_EXACT
if defined BUILD_JAVA_HOME exit /b 0
set "CAND=%~1"
set "REQ_MAJOR=%~2"
if not exist "%CAND%\bin\java.exe" exit /b 0
set "RAW_VER="
set "FOUND_MAJOR="
pushd "%CAND%\bin" >nul 2>&1
if errorlevel 1 exit /b 0
for /f "tokens=3" %%V in ('java.exe -version 2^>^&1 ^| findstr /i "version"') do (
  set "RAW_VER=%%~V"
)
popd >nul 2>&1
if not defined RAW_VER exit /b 0
for /f "delims=." %%M in ("%RAW_VER%") do set "FOUND_MAJOR=%%M"
if "%FOUND_MAJOR%"=="%REQ_MAJOR%" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=%FOUND_MAJOR%"
)
exit /b 0

:CHECK_JAVA_ON_PATH_EXACT
if defined BUILD_JAVA_HOME exit /b 0
set "REQ_MAJOR=%~1"
where java >nul 2>&1
if errorlevel 1 exit /b 0
set "PATH_JAVA_EXE="
set "PATH_JAVA_HOME="
for /f "tokens=*" %%P in ('where java 2^>nul') do (
  if not defined PATH_JAVA_EXE set "PATH_JAVA_EXE=%%~fP"
)
if not defined PATH_JAVA_EXE exit /b 0
for %%I in ("%PATH_JAVA_EXE%\..\..") do set "PATH_JAVA_HOME=%%~fI"
if defined PATH_JAVA_HOME call :CHECK_JAVA_EXACT "%PATH_JAVA_HOME%" "%REQ_MAJOR%"
exit /b 0

:CHECK_JAVA_HOME
if defined BUILD_JAVA_HOME exit /b 0
set "CAND=%~1"
if not exist "%CAND%\bin\java.exe" exit /b 0
set "RAW_VER="
set "FOUND_MAJOR="
pushd "%CAND%\bin" >nul 2>&1
if errorlevel 1 exit /b 0
for /f "tokens=3" %%V in ('java.exe -version 2^>^&1 ^| findstr /i "version"') do (
  set "RAW_VER=%%~V"
)
popd >nul 2>&1
if not defined RAW_VER exit /b 0
for /f "delims=." %%M in ("%RAW_VER%") do set "FOUND_MAJOR=%%M"
if "%FOUND_MAJOR%"=="17" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=17"
)
if "%FOUND_MAJOR%"=="18" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=18"
)
if "%FOUND_MAJOR%"=="19" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=19"
)
if "%FOUND_MAJOR%"=="20" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=20"
)
if "%FOUND_MAJOR%"=="21" (
  set "BUILD_JAVA_HOME=%CAND%"
  set "BUILD_JAVA_MAJOR=21"
)
exit /b 0

:CHECK_JAVA_ON_PATH
where java >nul 2>&1
if errorlevel 1 exit /b 0
set "PATH_JAVA_EXE="
set "PATH_JAVA_HOME="
for /f "tokens=*" %%P in ('where java 2^>nul') do (
  if not defined PATH_JAVA_EXE set "PATH_JAVA_EXE=%%~fP"
)
if not defined PATH_JAVA_EXE exit /b 0
for %%I in ("%PATH_JAVA_EXE%\..\..") do set "PATH_JAVA_HOME=%%~fI"
if defined PATH_JAVA_HOME call :CHECK_JAVA_HOME "%PATH_JAVA_HOME%"
exit /b 0
