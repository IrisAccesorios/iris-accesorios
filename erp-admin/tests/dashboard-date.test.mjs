import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDashboardChartLabel, getDashboardRangeError, isValidDashboardRange } from "../src/features/dashboard/utils/dashboard-date.utils.ts";

test("permite el límite de 366 días y rechaza 367 días", () => {
  assert.equal(isValidDashboardRange("2024-01-01", "2025-01-01"), true);
  assert.match(getDashboardRangeError("2024-01-01", "2025-01-02"), /366 días/);
  assert.match(getDashboardRangeError("2025-01-01", "2026-01-29"), /366 días/);
});

test("agrega el día de la semana según la zona local sin cambiar horas, semanas o meses", () => {
  assert.match(formatDashboardChartLabel("2026-10-26T06:00:00Z", "26 oct", "DAY"), /lun.*26.*oct/i);
  assert.match(formatDashboardChartLabel("2026-10-27T03:00:00Z", "26 oct", "DAY"), /lun.*26.*oct/i);
  for (const [granularity, label] of [["HOUR", "08:00"], ["WEEK", "Semana 1"], ["MONTH", "Oct"]]) {
    assert.equal(formatDashboardChartLabel("2026-10-26T06:00:00Z", label, granularity), label);
  }
});

test("explica fechas vacías, invertidas, inexistentes y futuras", () => {
  assert.match(getDashboardRangeError("", "2025-01-01"), /Selecciona/);
  assert.match(getDashboardRangeError("2025-02-01", "2025-01-01"), /posterior/);
  assert.match(getDashboardRangeError("2025-02-30", "2025-03-01"), /válidas/);
  assert.match(getDashboardRangeError("2999-01-01", "2999-01-02"), /futuras/);
  assert.equal(isValidDashboardRange("2025-01-01", "2025-01-01"), true);
});
