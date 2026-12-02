import table from './dry-air.json' with { type: 'json' };

export const dryAirTable = Object.freeze({
  id: table.id,
  pressurePa: table.pressurePa,
  source: table.source,
  minC: table.rows[0].temperatureC,
  maxC: table.rows[table.rows.length - 1].temperatureC,
});

/** Dry air at 101325 Pa. Input is film temperature in degrees Celsius. */
export function airAt(filmC: number) {
  if (!Number.isFinite(filmC) || filmC < dryAirTable.minC || filmC > dryAirTable.maxC) {
    throw new RangeError('AIR_MODEL_RANGE');
  }
  const upper = table.rows.findIndex(row => row.temperatureC >= filmC);
  const right = table.rows[upper];
  const left = table.rows[Math.max(0, upper - 1)];
  const fraction = right.temperatureC === filmC ? 1 :
    (filmC - left.temperatureC) / (right.temperatureC - left.temperatureC);
  function value(key: 'lambdaWmK' | 'nuM2s' | 'prandtl') {
    if (right.temperatureC === filmC) return right[key];
    return left[key] + fraction * (right[key] - left[key]);
  }
  return { lambdaWmK: value('lambdaWmK'), nuM2s: value('nuM2s'), prandtl: value('prandtl'),
    betaPerK: 1 / (filmC + 273.15), airTableVersion: table.id };
}
