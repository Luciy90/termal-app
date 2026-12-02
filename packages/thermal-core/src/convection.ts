import {airAt, dryAirTable} from '@termal/catalog'
import {calculateLinear} from './linear.ts'
import {validateInput} from './validation.ts'
import type {AirCalculationInput, CalculationResult, CalculationIssue} from './types.ts'

interface AirModel {
  minC: number
  maxC: number
  at: typeof airAt
}
const standardAir: AirModel = {...dryAirTable, at: airAt}

function convection(surfaceC: number, input: AirCalculationInput, air: AirModel) {
  const {ambientC, outside: {heightM, speedMps}} = input
  const filmC = surfaceC / 2 + ambientC / 2
  const {lambdaWmK, nuM2s, prandtl, betaPerK, airTableVersion} = air.at(filmC)
  const reynolds = speedMps * heightM / nuM2s
  const rayleigh = 9.80665 * betaPerK * (surfaceC - ambientC) * heightM ** 3 * prandtl / nuM2s ** 2
  const forcedNu = 0.664 * Math.sqrt(reynolds) * Math.cbrt(prandtl)
  const naturalNu = (0.825 + 0.387 * rayleigh ** (1 / 6) / (1 + (0.492 / prandtl) ** (9 / 16)) ** (8 / 27)) ** 2
  const hWm2K = lambdaWmK / heightM * Math.cbrt(forcedNu ** 3 + naturalNu ** 3)
  return {filmC, reynolds, rayleigh, prandtl, hWm2K, airTableVersion, heightM, speedMps}
}

interface AirResult extends Omit<CalculationResult, 'methodVersion'> {
  methodVersion: 'upward-air-1'
  convection: ReturnType<typeof convection> & {iterations: number; fluxResidualWm2: number}
}
type Outcome = {ok: true; result: AirResult} | {ok: false; error: CalculationIssue}

function failure(code: 'AIR_MODEL_RANGE' | 'NO_CONVERGENCE' | 'NUMERIC_RANGE', message: string): Outcome {
  return {ok: false, error: {code, path: 'outside', message}}
}

/** Fixed layer conductivities; external air film solved together with surface temperature. */
export function calculateWithAir(value: unknown, air: AirModel = standardAir): Outcome {
  const error = validateInput(value, 'upwardAir')
  if (error) return {ok: false, error}
  const input = value as AirCalculationInput
  const {gasC, ambientC, insideHWm2K, layers} = input
  const interiorR = 1 / insideHWm2K + layers.reduce((r, layer) =>
    r + layer.thicknessMm / 1000 / layer.manualLambdaWmK, 0)
  if (!Number.isFinite(interiorR) || interiorR <= 0) return failure('NUMERIC_RANGE', 'Проверьте сопротивления слоёв.')
  let low = Math.max(ambientC, 2 * air.minC - ambientC)
  let high = Math.min(gasC, 2 * air.maxC - ambientC)
  if (low > high) return failure('AIR_MODEL_RANGE', 'Температура плёнки вне таблицы сухого воздуха.')
  function evaluate(surfaceC: number) {
    const film = convection(surfaceC, input, air)
    const flux = (gasC - surfaceC) / interiorR
    return {film, flux, residual: flux - film.hWm2K * (surfaceC - ambientC)}
  }
  const left = evaluate(low), right = evaluate(high)
  if (![left.residual, right.residual].every(Number.isFinite)) return failure('NUMERIC_RANGE', 'Параметры обдува выходят за числовой диапазон.')
  if (left.residual < 0 || right.residual > 0) return failure('AIR_MODEL_RANGE', 'В пределах таблицы свойств воздуха решение отсутствует.')
  for (let iteration = 1; iteration <= 80; iteration++) {
    const surfaceC = low / 2 + high / 2
    const {film, flux, residual} = evaluate(surfaceC)
    if (high - low <= 0.001 && Math.abs(residual) <= 1e-5 * Math.max(1, Math.abs(flux))) {
      if (film.reynolds >= 5e5 || film.prandtl < 0.6 || film.rayleigh < 0.1 || film.rayleigh > 1e12) {
        return failure('AIR_MODEL_RANGE', 'Re, Pr или Ra вне области корреляции. Проверьте обдув или задайте наружный коэффициент.')
      }
      const profile = calculateLinear({...input, outside: {mode: 'manualH', hWm2K: film.hWm2K}})
      if (!profile.ok) return profile
      if (Math.abs(profile.result.outerSurfaceC - surfaceC) <= 0.001) {
        return {ok: true, result: {...profile.result, methodVersion: 'upward-air-1',
          convection: {...film, iterations: iteration, fluxResidualWm2: residual}}}
      }
    }
    if (residual > 0) low = surfaceC
    else high = surfaceC
  }
  return failure('NO_CONVERGENCE', 'Не достигнут баланс потоков за 80 итераций.')
}
