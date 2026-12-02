import test from 'node:test';
import assert from 'node:assert/strict';
import {airAt, createCustomMaterial, dryAirTable, lambdaAt, validateModel} from '../src/index.ts';

test('повтор температуры, отрицательные и бесконечные значения отвергаются', () => {
  const point = {temperatureC: 100, lambdaWmK: 0.3};
  for (const points of [[], [point], [point, point], [point, {...point, temperatureC: 90}],
    [point, {temperatureC: 200, lambdaWmK: Infinity}], [point, {temperatureC: 200, lambdaWmK: 0}]]) {
    assert.throws(() => validateModel({kind: 'table', points}), /INVALID_LAMBDA_MODEL/);
  }
});

test('у линейной модели проверяются концы диапазона и положительность', () => {
  const model = {kind: 'linear', interceptWmK: 0.5, slopeWmKPerC: 0.001, minC: 0, maxC: 600} as const;
  assert.equal(lambdaAt(model, 260), 0.76);
  assert.throws(() => lambdaAt(model, -1), /LAMBDA_RANGE/);
  assert.throws(() => lambdaAt({...model, slopeWmKPerC: -0.001}, 100), /INVALID_LAMBDA_MODEL/);
});

test('ручная карточка хранит источник и принимает только положительную λ', () => {
  const card = createCustomMaterial('local-12', '  Мой слой ', 0.2, 'Паспорт партии');
  assert.equal(card.name, 'Мой слой');
  assert.equal(card.source.kind, 'user');
  assert.equal(lambdaAt(card.model), 0.2);
  for (const value of [0, -1, NaN, Infinity]) assert.throws(() => createCustomMaterial('id', 'слой', value));
  assert.throws(() => createCustomMaterial('id', ' ', 1));
});

test('сухой воздух при 101325 Па, 20 °C, сверка с HEOS в СИ', () => {
  const p = airAt(20);
  assert.equal(dryAirTable.pressurePa, 101325);
  assert.equal(p.airTableVersion, dryAirTable.id);
  assert.ok(Math.abs(p.lambdaWmK - 0.0258738283) < 1e-9);
  assert.ok(Math.abs(p.nuM2s - 1.82056751785e-5 / 1.20457518249) < 1e-15);
  assert.ok(Math.abs(p.prandtl - 0.7079559784) < 1e-9);
  assert.equal(p.betaPerK, 1 / 293.15);
});

test('свойства воздуха интерполируются внутри области, оба края доступны', () => {
  const a = airAt(20), b = airAt(30), mid = airAt(25);
  for (const k of ['lambdaWmK', 'nuM2s', 'prandtl'] as const) {
    assert.ok(Math.abs(mid[k] - (a[k] + b[k]) / 2) < 1e-12);
  }
  for (const t of [-60, 1000]) assert.ok(airAt(t).nuM2s > 0);
  for (const t of [-61, 1001, NaN, Infinity]) assert.throws(() => airAt(t), /AIR_MODEL_RANGE/);
});


