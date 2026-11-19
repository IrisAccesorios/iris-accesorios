# ==============================================================================
# Script: audit-restoration-comparison.ps1
# Propósito: Auditoría comparativa exhaustiva entre ecommerce_db y ecom_restore_test_db
# Rol: Lead Data Engineer - Auditoría de Esquemas y Control de Calidad de Datos
# ==============================================================================
$ErrorActionPreference = "Stop"

$psqlExe = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$hostName = "localhost"
$port = "5432"
$user = "postgres"
$origDb = "ecommerce_db"
$restDb = "ecom_restore_test_db"

[System.Environment]::SetEnvironmentVariable('PGPASSWORD', 'post20d95a46')

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " AUDITORIA DE ESQUEMA Y CONTROL DE CALIDAD POST-RESTAURACION     " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Base Origen:      $origDb"
Write-Host "Base Restaurada:  $restDb`n"

function Invoke-PGQuery($db, $sql) {
    $res = & $psqlExe -h $hostName -p $port -U $user -d $db -At -F "|" -c $sql
    return $res
}

# ------------------------------------------------------------------------------
# 1. RESUMEN GLOBAL DE OBJETOS
# ------------------------------------------------------------------------------
Write-Host "[1/5] Comparando conteo global de objetos estructurales..." -ForegroundColor Yellow

$summarySql = @"
SELECT 
    (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') as tables,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'PRIMARY KEY') as pks,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY') as fks,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'UNIQUE') as uqs,
    (SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema = 'public' AND constraint_type = 'CHECK') as checks,
    (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') as indexes;
"@

$origSummary = (Invoke-PGQuery $origDb $summarySql) -split '\|'
$restSummary = (Invoke-PGQuery $restDb $summarySql) -split '\|'

Write-Host "  Metrica               | Origen (ecommerce_db) | Restaurada ($restDb) | Estado"
Write-Host "  ----------------------+-----------------------+----------------------+-------"
Write-Host "  Tablas Base           | $($origSummary[0].PadRight(21)) | $($restSummary[0].PadRight(20)) | $(if ($origSummary[0] -eq $restSummary[0]) {'[OK]'} else {'[DIFF]'})"
Write-Host "  Claves Primarias (PK) | $($origSummary[1].PadRight(21)) | $($restSummary[1].PadRight(20)) | $(if ($origSummary[1] -eq $restSummary[1]) {'[OK]'} else {'[DIFF]'})"
Write-Host "  Claves Foraneas (FK)  | $($origSummary[2].PadRight(21)) | $($restSummary[2].PadRight(20)) | $(if ($origSummary[2] -eq $restSummary[2]) {'[OK]'} else {'[DIFF]'})"
Write-Host "  Restricciones UNIQUE  | $($origSummary[3].PadRight(21)) | $($restSummary[3].PadRight(20)) | $(if ($origSummary[3] -eq $restSummary[3]) {'[OK]'} else {'[DIFF]'})"
Write-Host "  Restricciones CHECK   | $($origSummary[4].PadRight(21)) | $($restSummary[4].PadRight(20)) | $(if ($origSummary[4] -eq $restSummary[4]) {'[OK]'} else {'[DIFF]'})"
Write-Host "  Indices Totales       | $($origSummary[5].PadRight(21)) | $($restSummary[5].PadRight(20)) | $(if ($origSummary[5] -eq $restSummary[5]) {'[OK]'} else {'[DIFF]'})"

# ------------------------------------------------------------------------------
# 2. VERIFICACIÓN DE TIPOS NATIVOS DE POSTGRESQL (UUID, TIMESTAMPTZ, ENUMS)
# ------------------------------------------------------------------------------
Write-Host "`n[2/5] Auditando tipos de datos nativos (UUID, TIMESTAMPTZ, ENUM)..." -ForegroundColor Yellow

$typesSql = @"
SELECT 
    data_type, 
    count(*) 
FROM information_schema.columns 
WHERE table_schema = 'public' 
  AND data_type IN ('uuid', 'timestamp with time zone', 'integer', 'character varying', 'boolean', 'USER-DEFINED')
GROUP BY data_type 
ORDER BY data_type;
"@

$origTypes = Invoke-PGQuery $origDb $typesSql
$restTypes = Invoke-PGQuery $restDb $typesSql

$typesEqual = ($origTypes -join ';') -eq ($restTypes -join ';')
Write-Host "  Coincidencia exacta de distribucion de tipos de datos: $(if ($typesEqual) {'[OK] EXACTA'} else {'[DIFF] DESVIACION'})"
foreach ($line in $restTypes) {
    if (![string]::IsNullOrWhiteSpace($line)) {
        $parts = $line -split '\|'
        Write-Host "    - Tipo '$($parts[0])': $($parts[1]) columnas"
    }
}

# ------------------------------------------------------------------------------
# 3. AUDITORIA DE INTEGRIDAD REFERENCIAL (0 REGISTROS HUÉRFANOS)
# ------------------------------------------------------------------------------
Write-Host "`n[3/5] Ejecutando suite de consultas de integridad referencial (BE-DB-03)..." -ForegroundColor Yellow

$fkAuditSql = @"
SELECT 
    tc.table_name, 
    kcu.column_name, 
    ccu.table_name AS foreign_table_name,
    ccu.column_name AS foreign_column_name,
    tc.constraint_name
FROM information_schema.table_constraints AS tc 
JOIN information_schema.key_column_usage AS kcu
    ON tc.constraint_name = kcu.constraint_name
    AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage AS ccu
    ON ccu.constraint_name = tc.constraint_name
    AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
ORDER BY tc.table_name, kcu.column_name;
"@

$fkList = Invoke-PGQuery $restDb $fkAuditSql

$totalFkChecks = 0
$totalOrphans = 0
$fkReportLines = @()

foreach ($fkRow in $fkList) {
    if (![string]::IsNullOrWhiteSpace($fkRow)) {
        $cols = $fkRow -split '\|'
        $table = $cols[0]
        $col = $cols[1]
        $fTable = $cols[2]
        $fCol = $cols[3]
        $cName = $cols[4]

        $orphanSql = 'SELECT count(*) FROM public."' + $table + '" WHERE "' + $col + '" IS NOT NULL AND "' + $col + '" NOT IN (SELECT "' + $fCol + '" FROM public."' + $fTable + '");'
        $orphansRes = Invoke-PGQuery $restDb $orphanSql
        $orphans = if ($orphansRes) { $orphansRes.Trim() } else { "0" }
        
        $totalFkChecks++
        if ($orphans -ne "0") {
            $totalOrphans += [int]$orphans
            $fkReportLines += "  [FAIL] ${cName}: $table.$col -> $fTable.$fCol tiene $orphans huerfanos!"
        }
    }
}

Write-Host "  Total Relaciones FK Auditadas: $totalFkChecks"
Write-Host "  Total Registros Huerfanos:     $totalOrphans"
if ($totalOrphans -eq 0) {
    Write-Host "  [OK] Integridad referencial 100% conservada. 0 inconsistencias encontradas." -ForegroundColor Green
} else {
    Write-Host "  [FALLO CRITICO] Se encontraron registros huerfanos:" -ForegroundColor Red
    $fkReportLines | ForEach-Object { Write-Host $_ -ForegroundColor Red }
}

# ------------------------------------------------------------------------------
# 4. AUDITORIA ESPECÍFICA DE SEED EL SALVADOR (BE-DB-09/10 / INV-GEO-001)
# ------------------------------------------------------------------------------
Write-Host "`n[4/5] Auditando datos maestros de El Salvador (BE-DB-09/10)..." -ForegroundColor Yellow

$geoSql = @"
SELECT 
    (SELECT count(*) FROM public.departments) as depts,
    (SELECT count(*) FROM public.districts) as dists,
    (SELECT count(*) FROM public.districts WHERE department_id NOT IN (SELECT id FROM public.departments)) as orphans,
    (SELECT count(*) FROM (SELECT code, count(*) FROM public.departments GROUP BY code HAVING count(*) > 1) as d) as dup_depts,
    (SELECT count(*) FROM (SELECT department_id, name, count(*) FROM public.districts GROUP BY department_id, name HAVING count(*) > 1) as dup) as dup_dists;
"@

$geoStats = (Invoke-PGQuery $restDb $geoSql) -split '\|'

Write-Host "  Departamentos:           $($geoStats[0]) (Esperado: 14)"
Write-Host "  Distritos:               $($geoStats[1]) (Esperado: 262)"
Write-Host "  Distritos Huerfanos:     $($geoStats[2]) (Esperado: 0)"
Write-Host "  Codigos Depto Duplicados:$($geoStats[3]) (Esperado: 0)"
Write-Host "  Distritos Duplicados:    $($geoStats[4]) (Esperado: 0)"

if ($geoStats[0] -eq "14" -and $geoStats[1] -eq "262" -and $geoStats[2] -eq "0") {
    Write-Host "  [OK] Cobertura territorial completa de El Salvador validada." -ForegroundColor Green
} else {
    Write-Host "  [FAIL] Discrepancia en seed geografico de El Salvador." -ForegroundColor Red
}

# Desglose de distritos por departamento
$geoBreakdownSql = @"
SELECT d.code, d.name, count(dist.id) as total_distritos
FROM public.departments d
LEFT JOIN public.districts dist ON dist.department_id = d.id
GROUP BY d.code, d.name, d.id
ORDER BY d.id;
"@
$breakdownRows = Invoke-PGQuery $restDb $geoBreakdownSql

# ------------------------------------------------------------------------------
# 5. COMPARACIÓN DETALLADA DE CONTEO DE FILAS TABLA POR TABLA
# ------------------------------------------------------------------------------
Write-Host "`n[5/5] Comparando conteo de filas en todas las tablas (Origen vs Restaurada)..." -ForegroundColor Yellow

$tablesSql = "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;"
$allTables = Invoke-PGQuery $origDb $tablesSql

$comparisonRows = @()
$allCountsMatch = $true

foreach ($t in $allTables) {
    if (![string]::IsNullOrWhiteSpace($t)) {
        $cOrig = (Invoke-PGQuery $origDb "SELECT count(*) FROM public.`"$t`";").Trim()
        $cRest = (Invoke-PGQuery $restDb "SELECT count(*) FROM public.`"$t`";").Trim()
        $match = ($cOrig -eq $cRest)
        if (!$match) { $allCountsMatch = $false }
        $comparisonRows += [PSCustomObject]@{
            Table = $t
            Origen = $cOrig
            Restaurada = $cRest
            Match = if ($match) { "OK" } else { "DIFF" }
        }
    }
}

Write-Host "  Total Tablas Comparadas: $($comparisonRows.Count)"
Write-Host "  Concordancia 100% de conteos: $(if ($allCountsMatch) {'[OK] SI'} else {'[DIFF] DISCREPANCIA'})"

# Guardar informe temporal de soporte
$reportData = @{
    OrigSummary = $origSummary
    RestSummary = $restSummary
    GeoStats = $geoStats
    Breakdown = $breakdownRows
    TableComparisons = $comparisonRows
    TotalFks = $totalFkChecks
    TotalOrphans = $totalOrphans
}

$reportData | ConvertTo-Json -Depth 5 | Out-File -FilePath "..\backups\audit_comparison_data.json" -Encoding utf8
Write-Host "  [OK] Datos de auditoria guardados en ..\backups\audit_comparison_data.json" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " AUDITORIA DE CALIDAD DE DATOS CONCLUIDA EXITOSAMENTE           " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
