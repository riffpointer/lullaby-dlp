# LullabyDLP Release Build & Packaging Script

$ErrorActionPreference = "Stop"

Write-Host "==============================================" -ForegroundColor Cyan
Write-Host "          LullabyDLP Build System             " -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan

# 1. Ensure npm dependencies are installed
if (-not (Test-Path "node_modules")) {
    Write-Host "[Info] node_modules not found. Installing package dependencies..." -ForegroundColor Yellow
    npm install
}

# 2. Run Tauri build to compile the optimized production release
Write-Host "[Info] Invoking tauri compilation..." -ForegroundColor Yellow
npx tauri build

# 3. Locate compiled release binary
$releaseDir = "src-tauri\target\release"
$binPath = Join-Path $releaseDir "LullabyDLP.exe"
if (-not (Test-Path $binPath)) {
    $binPath = Join-Path $releaseDir "lullabydlp.exe"
}

if (-not (Test-Path $binPath)) {
    Write-Error "Could not locate compiled release executable in $releaseDir."
}

# 4. Retrieve current version from configuration
$tauriConf = Get-Content "src-tauri\tauri.conf.json" | ConvertFrom-Json
$version = $tauriConf.version
if (-not $version) {
    $version = "0.1.0"
}

# 5. Initialize build distribution directory
$distDir = "dist"
if (Test-Path $distDir) {
    Remove-Item $distDir -Recurse -Force
}
New-Item -ItemType Directory -Path $distDir | Out-Null

# 6. Copy standalone executable to dist folder
$destBinPath = Join-Path $distDir "LullabyDLP.exe"
Copy-Item $binPath $destBinPath

# 7. Package executable into ZIP archive
$zipName = "LullabyDLP-v$version-windows-x64.zip"
$zipPath = Join-Path $distDir $zipName

Write-Host "[Info] Packaging release binary into ZIP archive..." -ForegroundColor Yellow
Compress-Archive -Path $destBinPath -DestinationPath $zipPath -Force

# 8. Copy installer bundles into dist folder
$bundleSourceDir = "src-tauri\target\release\bundle"
if (Test-Path $bundleSourceDir) {
    Write-Host "[Info] Copying bundle installers (MSI, NSIS setup) to dist folder..." -ForegroundColor Yellow
    Get-ChildItem -Path $bundleSourceDir -File -Recurse | ForEach-Object {
        $destPath = Join-Path $distDir $_.Name
        Copy-Item $_.FullName $destPath -Force
        Write-Host "  Copied: $_.Name" -ForegroundColor Gray
    }
}

Write-Host "`n==============================================" -ForegroundColor Green
Write-Host " Build & Packaging completed successfully!    " -ForegroundColor Green
Write-Host " Output files are ready in the 'dist' folder. " -ForegroundColor Green
Write-Host "==============================================" -ForegroundColor Green
