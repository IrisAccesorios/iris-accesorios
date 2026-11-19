# ==============================================================================
# Quality Gate Automatizado Pre-Migración Crítica (BE-DB-06)
# ==============================================================================
param (
    [Parameter(Mandatory = $true)]
    [string]$DumpPath
)

$ErrorActionPreference = "Stop"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " EVALUANDO QUALITY GATE PRE-MIGRACION CRITICA (FAIL-FAST)        " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# Gateway 1: Variables de Entorno
$hasPassword = [System.Environment]::GetEnvironmentVariable('PGPASSWORD')
$hasPgPassWin = Test-Path "$env:APPDATA\postgresql\pgpass.conf"
$hasPgPassUnix = Test-Path "$HOME\.pgpass"

if ([string]::IsNullOrWhiteSpace($hasPassword) -and !$hasPgPassWin -and !$hasPgPassUnix) {
    Write-Host "FAIL-FAST: Gateway 1 FAILED - No se detectaron credenciales seguras (PGPASSWORD/.pgpass)." -ForegroundColor Red
    exit 101
}
Write-Host "PASS: Gateway 1 - Credenciales configuradas en entorno seguro." -ForegroundColor Green

# Gateway 2: Existencia del archivo
if (!(Test-Path -Path $DumpPath -PathType Leaf)) {
    Write-Host "FAIL-FAST: Gateway 2 FAILED - El archivo de volcado no existe en $DumpPath." -ForegroundColor Red
    exit 102
}
Write-Host "PASS: Gateway 2 - Archivo de dump detectado." -ForegroundColor Green

# Gateway 3: Tamaño > 0
$item = Get-Item $DumpPath
if ($item.Length -le 0) {
    Write-Host "FAIL-FAST: Gateway 3 FAILED - El archivo tiene 0 bytes (Volcado Vacio)." -ForegroundColor Red
    exit 103
}
$lenStr = $item.Length
Write-Host "PASS: Gateway 3 - Tamano valido ($lenStr bytes)." -ForegroundColor Green

# Gateway 4: pg_restore --list
$pgRestoreExe = $null
$pgCmd = Get-Command "pg_restore" -ErrorAction SilentlyContinue
if ($pgCmd) {
    $pgRestoreExe = $pgCmd.Source
} else {
    $standardPaths = @(
        "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe",
        "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe",
        "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe"
    )
    foreach ($p in $standardPaths) {
        if (Test-Path $p) {
            $pgRestoreExe = $p
            break
        }
    }
}

if (!$pgRestoreExe) {
    Write-Host "FAIL-FAST: Gateway 4 FAILED - Binario pg_restore no encontrado." -ForegroundColor Red
    exit 104
}

$tocOutput = & $pgRestoreExe --list $DumpPath 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL-FAST: Gateway 4 FAILED - pg_restore --list reporto corrupcion de archivo." -ForegroundColor Red
    exit 104
}
Write-Host "PASS: Gateway 4 - Cabecera y TOC verificados exitosamente con pg_restore." -ForegroundColor Green

# Gateway 5: SHA-256
$hash = (Get-FileHash -Path $DumpPath -Algorithm SHA256).Hash.ToLower()
if ([string]::IsNullOrWhiteSpace($hash)) {
    Write-Host "FAIL-FAST: Gateway 5 FAILED - No se pudo calcular el hash SHA-256." -ForegroundColor Red
    exit 105
}
Write-Host "PASS: Gateway 5 - SHA-256 certificado: $hash" -ForegroundColor Green

# Gateway 6: Aislamiento Git
$gitIgnored = $false
try {
    & git check-ignore -q $DumpPath
    if ($LASTEXITCODE -eq 0) {
        $gitIgnored = $true
    }
} catch {
    $gitIgnored = $false
}

if (!$gitIgnored) {
    Write-Host "FAIL-FAST: Gateway 6 FAILED - El archivo NO esta protegido por .gitignore." -ForegroundColor Red
    exit 106
}
Write-Host "PASS: Gateway 6 - Archivo aislado del repositorio Git." -ForegroundColor Green

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " QUALITY GATE 100% APROBADO: SE AUTORIZA LA MIGRACION CRITICA    " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
exit 0
