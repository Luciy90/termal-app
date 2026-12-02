import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculateLinear } from '@termal/thermal-core'
import type { CalculationInput, CalculationIssue } from '@termal/thermal-core'

const fixture: CalculationInput = {
  revision: 12,
  gasC: 873.1,
  ambientC: 23,
  insideHWm2K: 20,
  outside: { mode: 'manualH', hWm2K: 10 },
  thresholdC: 60,
  layers: [
    { layerId: 'a', label: 'A', thicknessMm: 100, manualLambdaWmK: 1 },
    { layerId: 'b', label: 'B', thicknessMm: 80, manualLambdaWmK: 0.2 },
    { layerId: 'c', label: 'C', thicknessMm: 20, manualLambdaWmK: 0.1 },
    { layerId: 'd', label: 'D', thicknessMm: 4, manualLambdaWmK: 40 },
  ],
}

function solve(input: CalculationInput) {
  const outcome = calculateLinear(input)
  assert.ok(outcome.ok, !outcome.ok ? JSON.stringify(outcome.error) : undefined)
  return outcome.result
}

function checkError(input: unknown, code: CalculationIssue['code'], path: string, layerId?: string) {
  const outcome = calculateLinear(input)
  assert.equal(outcome.ok, false)
  assert.equal(outcome.error.code, code)
  assert.equal(outcome.error.path, path)
  assert.equal(outcome.error.layerId, layerId)
  assert.deepEqual(JSON.parse(JSON.stringify(outcome)), outcome)
}

function close(actual: number, expected: number, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected} при допуске ${tolerance}`)
}

test('Эталон A: сопротивления, поток, температуры, толщины и баланс', () => {
  const result = solve(fixture)
  assert.equal(result.revision, fixture.revision)
  assert.equal(result.methodVersion, 'linear-1')
  assert.equal(result.insideHWm2K, 20)
  assert.equal(result.outsideHWm2K, 10)
  close(result.rInsideM2KW, 0.05)
  close(result.rWallM2KW, 0.7001)
  close(result.rOutsideM2KW, 0.1)
  close(result.rTotalM2KW, 0.8501)
  close(result.heatFluxWm2, 1000)
  close(result.hotSurfaceC, 823.1)
  close(result.outerSurfaceC, 123)
  close(result.insideFilmDropK, 50)
  close(result.outsideFilmDropK, 100)
  assert.equal(result.thresholdC, 60)
  assert.equal(result.thresholdExceeded, true)
  assert.equal(result.layers.length, 4)
  assert.equal(result.nodes.length, 5)
  const xs = [0, 100, 180, 200, 204]
  const ts = [823.1, 723.1, 323.1, 123.1, 123]
  const resistances = [0.1, 0.4, 0.2, 0.0001]
  const drops = [100, 400, 200, 0.1]
  for (const [index, node] of result.nodes.entries()) {
    close(node.xMm, xs[index])
    close(node.temperatureC, ts[index])
  }
  for (const [index, layer] of result.layers.entries()) {
    assert.equal(layer.layerId, fixture.layers[index].layerId)
    assert.equal(layer.label, fixture.layers[index].label)
    close(layer.thicknessMm, fixture.layers[index].thicknessMm)
    close(layer.manualLambdaWmK, fixture.layers[index].manualLambdaWmK)
    close(layer.startXmm, xs[index])
    close(layer.endXmm, xs[index + 1])
    close(layer.resistanceM2KW, resistances[index])
    close(layer.hotC, ts[index])
    close(layer.coldC, ts[index + 1])
    close(layer.meanC, (ts[index] + ts[index + 1]) / 2)
    close(layer.dropK, drops[index])
  }
  close(result.balance.energyResidualK, 0, result.balance.toleranceK)
  close(result.balance.outerSurfaceResidualK, 0, result.balance.toleranceK)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
})

test('Одна стенка при 15 °C снаружи и строгое сравнение с порогом', () => {
  const input: CalculationInput = {
    ...fixture,
    gasC: 215,
    ambientC: 15,
    insideHWm2K: 8,
    outside: { mode: 'manualH', hWm2K: 8 },
    thresholdC: 65,
    layers: [{ layerId: 'wall', label: 'Стенка', thicknessMm: 250, manualLambdaWmK: 1 }],
  }
  const result = solve(input)
  assert.deepEqual(result.nodes, [{ xMm: 0, temperatureC: 165 }, { xMm: 250, temperatureC: 65 }])
  assert.equal(result.heatFluxWm2, 400)
  assert.equal(result.layers[0].meanC, 115)
  assert.equal(result.thresholdExceeded, false)
  assert.equal(solve({ ...input, thresholdC: 64.99999999999999 }).thresholdExceeded, true)
})

test('Перестановка A/B сохраняет поток и температуры поверхностей', () => {
  const original = solve(fixture)
  const [a, b, ...rest] = fixture.layers
  const reordered = solve({ ...fixture, layers: [b, a, ...rest] })
  close(reordered.heatFluxWm2, original.heatFluxWm2)
  close(reordered.hotSurfaceC, original.hotSurfaceC)
  close(reordered.outerSurfaceC, original.outerSurfaceC)
  close(reordered.nodes[1].xMm, 80)
  close(reordered.nodes[1].temperatureC, 423.1)
  close(reordered.nodes[2].temperatureC, original.nodes[2].temperatureC)
})

test('Тонкий металл сохраняет малоразмерное падение и отдельный узел', () => {
  const thinMetal = { ...fixture.layers[3], thicknessMm: 1e-5 }
  const result = solve({ ...fixture, layers: [...fixture.layers.slice(0, 3), thinMetal] })
  assert.ok(result.nodes[4].xMm > result.nodes[3].xMm)
  assert.ok(result.nodes[4].temperatureC < result.nodes[3].temperatureC)
  close(result.layers[3].resistanceM2KW, 2.5e-10, 1e-22)
  close(result.layers[3].dropK, result.heatFluxWm2 * 2.5e-10, 1e-18)
})

test('Ошибки указывают на конкретные поля и слои', () => {
  checkError(null, 'INVALID_INPUT', 'input')
  checkError({ ...fixture, revision: 1.5 }, 'INVALID_INPUT', 'revision')
  checkError({ ...fixture, gasC: NaN }, 'NON_FINITE', 'gasC')
  checkError({ ...fixture, ambientC: -273.15 }, 'ABSOLUTE_ZERO', 'ambientC')
  checkError({ ...fixture, gasC: 23 }, 'TEMPERATURE_ORDER', 'gasC')
  checkError({ ...fixture, insideHWm2K: -1 }, 'NON_POSITIVE', 'insideHWm2K')
  checkError({ ...fixture, outside: { mode: 'manualH', hWm2K: 0 } }, 'NON_POSITIVE', 'outside.hWm2K')
  checkError({ ...fixture, outside: { mode: 'upwardAir', speedMps: 1 } }, 'UNSUPPORTED_OUTSIDE_MODE', 'outside.mode')
  checkError({ ...fixture, thresholdC: Infinity }, 'NON_FINITE', 'thresholdC')
  checkError({ ...fixture, layers: [] }, 'NO_LAYERS', 'layers')
  checkError({ ...fixture, layers: [fixture.layers[0], fixture.layers[0]] }, 'DUPLICATE_LAYER_ID', 'layers.1.layerId', 'a')
  checkError({ ...fixture, layers: [{ ...fixture.layers[0], thicknessMm: 0 }] }, 'NON_POSITIVE', 'layers.0.thicknessMm', 'a')
  checkError({ ...fixture, layers: [{ ...fixture.layers[0], manualLambdaWmK: 0 }] }, 'NON_POSITIVE', 'layers.0.manualLambdaWmK', 'a')
  checkError({ ...fixture, layers: [null] }, 'INVALID_INPUT', 'layers.0')
})

test('Экстремальные значения получают числовую диагностику', () => {
  const largest = Number.MAX_VALUE
  const smallest = Number.MIN_VALUE
  const [a, b] = fixture.layers
  checkError({ ...fixture, insideHWm2K: smallest }, 'NUMERIC_RANGE', 'insideHWm2K')
  checkError({ ...fixture, layers: [{ ...a, thicknessMm: smallest }] }, 'NUMERIC_RANGE', 'layers.0', 'a')
  checkError({
    ...fixture,
    layers: [{ ...a, thicknessMm: largest }, { ...b, thicknessMm: largest }],
  }, 'NUMERIC_RANGE', 'layers.1.thicknessMm', 'b')
  checkError({
    ...fixture,
    layers: [{ ...a, thicknessMm: largest }, b],
  }, 'INDISTINGUISHABLE_NODE', 'layers.1.thicknessMm', 'b')
  checkError({ ...fixture, gasC: largest, insideHWm2K: 1e30, outside: { mode: 'manualH', hWm2K: 1e30 } },
    'NUMERIC_RANGE', 'heatFluxWm2')
})
