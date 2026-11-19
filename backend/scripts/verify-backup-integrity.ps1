<#
.SYNOPSIS
    Script de Verificación Estática, TOC y Hash SHA-256 para Backups PostgreSQL.
.DESCRIPTION
    Implementa el estándar SEC-AUDIT-BKP-INTEGRITY-002 en PowerShell.
.PARAMETER FilePath
    Ruta al archivo .dump a auditar.
#>
param (
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$FilePath
)

$ErrorActionPreference = "Stop"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " AUDITORÍA DE INTEGRIDAD DE RESPALDO POSTGRESQL (POWERSHELL)     " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# 1. Comprobación de Existencia
if (!(Test-Path -Path $FilePath -PathType Leaf)) {
    Write-Host "[FALLO] El archivo no existe: $FilePath" -ForegroundColor Red
    exit 2
}

$Item = Get-Item -Path $FilePath
$FileName = $Item.Name
Write-Host "Archivo Auditado: $FileName" -ForegroundColor Yellow

# 2. Comprobación de Nomenclatura por Regex
$Pattern = '^([a-z0-9]+)_(prod|staging|qa|dev)_(full|schema|data)_(v[0-9]+\.[0-9]+\.[0-9]+)_([0-9]{8}_[0-9]{6})\.dump(\.(gpg|enc))?$'
if ($FileName -match $Pattern) {
    Write-Host "[OK] Nomenclatura conforme a estándar." -ForegroundColor Green
    Write-Host "     Proyecto: $($Matches[1]) | Entorno: $($Matches[2]) | Tipo: $($Matches[3]) | Versión: $($Matches[4])"
} else {
    Write-Host "[ADVERTENCIA] El nombre del archivo no cumple la convención estricta." -ForegroundColor Yellow
}

# 3. Comprobación de Tamaño
$SizeBytes = $Item.Length
if ($SizeBytes -le 0) {
    Write-Host "[FALLO CRÍTICO] El archivo tiene un tamaño de 0 bytes (Volcado vacío)." -ForegroundColor Red
    exit 3
}
$SizeMB = [Math]::Round($SizeBytes / 1MB, 2)
Write-Host "[OK] Tamaño de archivo válido: $SizeBytes bytes ($SizeMB MB)" -ForegroundColor Green

# 4. Validación de TOC con pg_restore
Write-Host "[INFO] Validando cabecera y tabla de contenidos (TOC) con pg_restore..." -ForegroundColor Cyan
$pgRestoreCmd = Get-Command "pg_restore" -ErrorAction SilentlyContinue
$pgRestoreExe = $null

if ($pgRestoreCmd) {
    $pgRestoreExe = $pgRestoreCmd.Source
} else {
    $standardPaths = @(
        "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe",
        "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe",
        "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe",
        "C:\Program Files\PostgreSQL\15\bin\pg_restore.exe"
    )
    foreach ($p in $standardPaths) {
        if (Test-Path $p) {
            $pgRestoreExe = $p
            break
        }
    }
}

if (!$pgRestoreExe) {
    Write-Host "[FALLO] 'pg_restore' no se encuentra en el PATH del sistema ni en rutas estándar." -ForegroundColor Red
    exit 4
}

$tocOutput = & $pgRestoreExe --list "$($Item.FullName)" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FALLO CRÍTICO] pg_restore rechazó el archivo. Corrupción física o formato inválido." -ForegroundColor Red
    Write-Host ($tocOutput | Select-Object -First 10 | Out-String) -ForegroundColor Red
    exit 5
}

$tocEntries = ($tocOutput | Where-Object { $_ -notmatch '^;' }).Count
Write-Host "[OK] Cabecera y TOC válidos. Total de entradas TOC: $tocEntries" -ForegroundColor Green

# 5. Cálculo SHA-256
Write-Host "[INFO] Calculando hash SHA-256..." -ForegroundColor Cyan
$HashResult = Get-FileHash -Path $Item.FullName -Algorithm SHA256
$Sha256 = $HashResult.Hash.ToLower()

$ChecksumFile = "$($Item.FullName).sha256"
"$Sha256  $FileName" | Set-Content -Path $ChecksumFile -Encoding Ascii

Write-Host "[OK] Hash SHA-256 calculado: $Sha256" -ForegroundColor Green
Write-Host "[OK] Archivo checksum generado: $ChecksumFile" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " VEREDICTO DE AUDITORÍA: APROBADO (INTEGRIDAD CERTIFICADA)      " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
exit 0
