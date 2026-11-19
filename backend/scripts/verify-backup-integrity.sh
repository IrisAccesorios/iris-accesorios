#!/usr/bin/env bash
# ==============================================================================
# Script: verify-backup-integrity.sh
# Estándar: SEC-AUDIT-BKP-INTEGRITY-002
# Propósito: Auditoría estática, validación de cabecera TOC (pg_restore) y cálculo SHA-256
# ==============================================================================
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

if [ "$#" -lt 1 ]; then
    echo -e "${RED}[ERROR] Uso: $0 <ruta_al_archivo.dump>${NC}"
    exit 1
fi

TARGET_FILE="$1"
FILENAME=$(basename "${TARGET_FILE}")

echo -e "${BLUE}=================================================================${NC}"
echo -e "${BLUE} AUDITORÍA DE INTEGRIDAD DE RESPALDO POSTGRESQL                 ${NC}"
echo -e "${BLUE}=================================================================${NC}"
echo -e "Archivo Auditado: ${YELLOW}${FILENAME}${NC}"

# 1. Comprobación de Existencia Física
if [ ! -f "${TARGET_FILE}" ]; then
    echo -e "${RED}[FALLO] El archivo no existe en la ruta especificada.${NC}"
    exit 2
fi

# 2. Comprobación de Nomenclatura Estándar mediante Regex
REGEX='^([a-z0-9]+)_(prod|staging|qa|dev)_(full|schema|data)_(v[0-9]+\.[0-9]+\.[0-9]+)_([0-9]{8}_[0-9]{6})\.dump(\.(gpg|enc))?$'
if [[ ! "${FILENAME}" =~ ${REGEX} ]]; then
    echo -e "${YELLOW}[ADVERTENCIA] El nombre '${FILENAME}' no cumple la convención estricta:${NC}"
    echo -e "${YELLOW}  Esperado: [proyecto]_[ambiente]_[tipo]_[schema_version]_[YYYYMMDD_HHMMSS].dump${NC}"
else
    echo -e "${GREEN}[OK] Convención de nomenclatura válida.${NC}"
    echo -e "     Proyecto: ${BASH_REMATCH[1]} | Ambiente: ${BASH_REMATCH[2]} | Tipo: ${BASH_REMATCH[3]} | Versión: ${BASH_REMATCH[4]}"
fi

# 3. Comprobación de Tamaño de Archivo (No Nulo)
FILE_SIZE_BYTES=$(stat -c%s "${TARGET_FILE}" 2>/dev/null || stat -f%z "${TARGET_FILE}" 2>/dev/null || wc -c < "${TARGET_FILE}")
if [ "${FILE_SIZE_BYTES}" -le 0 ]; then
    echo -e "${RED}[FALLO CRÍTICO] El archivo tiene un tamaño de 0 bytes (Volcado Vacío o Fallido).${NC}"
    exit 3
fi
FILE_SIZE_MB=$(awk "BEGIN {printf \"%.2f\", ${FILE_SIZE_BYTES}/1048576}")
echo -e "${GREEN}[OK] Tamaño de archivo válido:${NC} ${FILE_SIZE_BYTES} bytes (${FILE_SIZE_MB} MB)"

# 4. Verificación Estática y Lectura de TOC con pg_restore
echo -e "${BLUE}[INFO] Verificando cabecera y consistencia TOC mediante pg_restore --list...${NC}"
if ! command -v pg_restore >/dev/null 2>&1; then
    echo -e "${RED}[FALLO] Binario 'pg_restore' no encontrado en el PATH del sistema.${NC}"
    exit 4
fi

TOC_OUTPUT=$(pg_restore --list "${TARGET_FILE}" 2>&1)
TOC_STATUS=$?

if [ ${TOC_STATUS} -ne 0 ]; then
    echo -e "${RED}[FALLO CRÍTICO] pg_restore rechazó el archivo. Estructura corrupta o incompatible.${NC}"
    echo -e "${RED}Detalle de error:${NC}"
    echo "${TOC_OUTPUT}" | head -n 10
    exit 5
fi

TOC_COUNT=$(echo "${TOC_OUTPUT}" | grep -c -v '^;' || true)
if [ "${TOC_COUNT}" -eq 0 ]; then
    echo -e "${YELLOW}[ADVERTENCIA] El archivo TOC no contiene objetos catalogados.${NC}"
else
    echo -e "${GREEN}[OK] Cabecera y TOC válidos.${NC} Total de entradas TOC catalogadas: ${TOC_COUNT}"
fi

# 5. Cálculo Criptográfico de Hash SHA-256
echo -e "${BLUE}[INFO] Calculando firma criptográfica SHA-256...${NC}"
if command -v sha256sum >/dev/null 2>&1; then
    SHA256_HASH=$(sha256sum "${TARGET_FILE}" | awk '{print $1}')
else
    SHA256_HASH=$(shasum -a 256 "${TARGET_FILE}" | awk '{print $1}')
fi

echo "${SHA256_HASH}  ${FILENAME}" > "${TARGET_FILE}.sha256"

echo -e "${GREEN}[OK] Hash SHA-256 calculado:${NC}"
echo -e "     ${YELLOW}${SHA256_HASH}${NC}"
echo -e "${GREEN}[OK] Archivo de verificación generado:${NC} ${TARGET_FILE}.sha256"

echo -e "${BLUE}=================================================================${NC}"
echo -e "${GREEN} VEREDICTO DE AUDITORÍA: APROBADO (INTEGRIDAD CERTIFICADA)      ${NC}"
echo -e "${BLUE}=================================================================${NC}"
exit 0
