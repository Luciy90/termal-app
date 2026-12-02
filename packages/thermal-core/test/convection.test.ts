import assert from 'node:assert/strict'
import test from 'node:test'
import {calculateWithAir, type AirCalculationInput} from '@termal/thermal-core'

const wall: AirCalculationInput = {
  revision: 1, gasC: 873.1, ambientC: 23, insideHWm2K: 20, thresholdC: 60,
  outside: {mode: 'upwardAir', speedMps: 1, heightM: 0.5, verticalPlateUpwardFlowConfirmed: true},
  layers: [[100,1],[80,0.2],[20,0.1],[4,40]].map(([thicknessMm, manualLambdaWmK], i) =>
    ({layerId: String(i), label: 'Слой ' + i, thicknessMm, manualLambdaWmK})),
}

test('эталон B — фиксированные свойства, профиль и две невязки', () => {
  const result = calculateWithAir(wall, {minC: -60, maxC: 1000, at: () =>
    ({lambdaWmK: .028, nuM2s: 1.7e-5, prandtl: .71, betaPerK: 1 / 320, airTableVersion: 'fixture'})})
  assert.ok(result.ok)
  const r = result.result
  assert.ok(Math.abs(r.outsideHWm2K - 8.1750) < .001)
  assert.ok(Math.abs(r.outerSurfaceC - 142.194) < .002)
  assert.ok(Math.abs(r.heatFluxWm2 - 974.412) < .01)
  assert.ok(Math.abs(r.convection.fluxResidualWm2) <= 1e-5 * r.heatFluxWm2)
  assert.ok(Math.abs(r.balance.energyResidualK) <= r.balance.toleranceK)
  assert.equal(r.nodes.length, 5)
})

test('сравнение с отдельным расчётом по HEOS для нулевой скорости и для 1 м/с', () => {
  for (const [speedMps, surfaceC, flux] of [[0,163.8727573,945.5102556], [1,149.0767029,965.2356981]]) {
    const r = calculateWithAir({...wall, outside: {...wall.outside, speedMps}})
    assert.ok(r.ok)
    assert.ok(Math.abs(r.result.outerSurfaceC - surfaceC) < .02)
    assert.ok(Math.abs(r.result.heatFluxWm2 - flux) < .03)
    assert.equal(r.result.convection.reynolds === 0, speedMps === 0)
  }
})

test('ошибки обдува, область корреляций и свойства воздуха', () => {
  for (const [extra, code] of [
    [{speedMps: -1}, 'INVALID_INPUT'], [{heightM: 0}, 'NON_POSITIVE'],
    [{verticalPlateUpwardFlowConfirmed: false}, 'AIR_MODEL_RANGE'], [{speedMps: 500}, 'AIR_MODEL_RANGE'],
    [{heightM: 1e-5}, 'AIR_MODEL_RANGE'],
  ] as const) {
    const r = calculateWithAir({...wall, outside: {...wall.outside, ...extra}})
    assert.ok(!r.ok)
    assert.equal(r.error.code, code)
  }
  const exceeded = calculateWithAir({...wall, gasC: 2000, ambientC: 1100})
  assert.ok(!exceeded.ok)
  assert.equal(exceeded.error.code, 'AIR_MODEL_RANGE')
})
