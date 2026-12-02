import type { CalculationInput, CalculationIssue, CalculationOutcome, LayerResult, ProfileNode } from './types.ts'
import { validateInput } from './validation.ts'

function numericRange(path: string, layerId?: string): CalculationOutcome {
  const error: CalculationIssue = {
    code: 'NUMERIC_RANGE',
    path,
    message: 'Промежуточная величина вышла за числовой диапазон расчёта.',
  }
  if (layerId !== undefined) error.layerId = layerId
  return { ok: false, error }
}

function positiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

export function calculateLinear(value: unknown): CalculationOutcome {
  const inputError = validateInput(value)
  if (inputError) return { ok: false, error: inputError }

  const { revision, gasC, ambientC, insideHWm2K, outside, thresholdC, layers } = value as CalculationInput
  const outsideHWm2K = outside.hWm2K
  const rInsideM2KW = 1 / insideHWm2K
  if (!positiveFinite(rInsideM2KW)) return numericRange('insideHWm2K')
  const rOutsideM2KW = 1 / outsideHWm2K
  if (!positiveFinite(rOutsideM2KW)) return numericRange('outside.hWm2K')

  let rWallM2KW = 0
  let xMm = 0
  const geometry = []
  for (const [index, { layerId, label, thicknessMm, manualLambdaWmK }] of layers.entries()) {
    const resistanceM2KW = (thicknessMm / 1000) / manualLambdaWmK
    if (!positiveFinite(resistanceM2KW)) return numericRange('layers.' + index, layerId)
    const endXmm = xMm + thicknessMm
    const path = 'layers.' + index + '.thicknessMm'
    if (!Number.isFinite(endXmm)) return numericRange(path, layerId)
    if (endXmm <= xMm) {
      return {
        ok: false,
        error: {
          code: 'INDISTINGUISHABLE_NODE',
          path,
          layerId,
          message: 'Толщина слоя слишком мала, чтобы различить соседние координаты.',
          context: { startXmm: xMm, thicknessMm },
        },
      }
    }
    geometry.push({ layerId, label, thicknessMm, manualLambdaWmK, resistanceM2KW, startXmm: xMm, endXmm })
    rWallM2KW += resistanceM2KW
    xMm = endXmm
  }

  const rTotalM2KW = rInsideM2KW + rWallM2KW + rOutsideM2KW
  if (!positiveFinite(rTotalM2KW)) return numericRange('rTotalM2KW')
  const totalDropK = gasC - ambientC
  const heatFluxWm2 = totalDropK / rTotalM2KW
  if (!positiveFinite(heatFluxWm2)) return numericRange('heatFluxWm2')
  const insideFilmDropK = heatFluxWm2 * rInsideM2KW
  const outsideFilmDropK = heatFluxWm2 * rOutsideM2KW
  const hotSurfaceC = gasC - insideFilmDropK
  const independentOuterC = ambientC + outsideFilmDropK
  if (![hotSurfaceC, independentOuterC].every(Number.isFinite)) return numericRange('nodes')

  const toleranceK = 1e-8 * Math.max(1, Math.abs(gasC), Math.abs(ambientC), totalDropK)
  const nodes: ProfileNode[] = [{ xMm: 0, temperatureC: hotSurfaceC }]
  const results: LayerResult[] = []
  let hotC = hotSurfaceC
  let wallDropK = 0
  for (const [index, layer] of geometry.entries()) {
    const dropK = heatFluxWm2 * layer.resistanceM2KW
    const coldC = hotC - dropK
    const meanC = hotC - dropK / 2
    if (![dropK, coldC, meanC].every(Number.isFinite)) return numericRange('layers.' + index, layer.layerId)
    results.push({ ...layer, hotC, coldC, meanC, dropK })
    nodes.push({ xMm: layer.endXmm, temperatureC: coldC })
    wallDropK += dropK
    hotC = coldC
  }

  const outerSurfaceC = hotC
  const energyResidualK = (insideFilmDropK + wallDropK + outsideFilmDropK) - totalDropK
  const outerSurfaceResidualK = outerSurfaceC - independentOuterC
  if (![energyResidualK, outerSurfaceResidualK].every(Number.isFinite)) return numericRange('balance')
  if (Math.abs(energyResidualK) > toleranceK || Math.abs(outerSurfaceResidualK) > toleranceK
    || hotSurfaceC - gasC > toleranceK || ambientC - outerSurfaceC > toleranceK) {
    return {
      ok: false,
      error: {
        code: 'BALANCE_ERROR',
        path: 'balance',
        message: 'Температурный профиль не прошёл проверку теплового баланса.',
        context: { energyResidualK, outerSurfaceResidualK, toleranceK },
      },
    }
  }

  return {
    ok: true,
    result: {
      revision,
      methodVersion: 'linear-1',
      insideHWm2K,
      outsideHWm2K,
      rInsideM2KW,
      rWallM2KW,
      rOutsideM2KW,
      rTotalM2KW,
      heatFluxWm2,
      hotSurfaceC,
      outerSurfaceC,
      thresholdC,
      thresholdExceeded: outerSurfaceC > thresholdC,
      insideFilmDropK,
      outsideFilmDropK,
      layers: results,
      nodes,
      balance: { energyResidualK, outerSurfaceResidualK, toleranceK },
    },
  }
}
