import test from 'node:test';
import assert from 'node:assert/strict';
import {listMaterials, referenceValueAt} from '../src/index.ts';

test('ШТ и МКР имеют только явно выбираемые нормативные потолки', () => {
  const norms: [string, number, number][] = [
    ['sht-1-3', 350, .60], ['sht-1-3', 650, .70], ['sht-1-0', 350, .50], ['sht-1-0', 650, .60],
    ['sht-0-4', 350, .20], ['sht-0-4', 650, .25], ['mkrp-340', 600, .23], ['mkrp-450', 600, .28], ['mkrk-500', 600, .16],
  ];
  for (const [id, nominalC, value] of norms) {
    for (const t of [nominalC - 25, nominalC, nominalC + 25]) {
      const v = referenceValueAt(id, {kind: 'select-upper-limit', nominalC, meanC: t});
      assert.equal(v.lambdaWmK, value);
      assert.equal(v.valueType, 'upper-limit');
    }
    for (const t of [nominalC - 26, nominalC + 26, NaN, 500]) {
      assert.throws(() => referenceValueAt(id, {kind: 'select-upper-limit', nominalC, meanC: t}), /LAMBDA_RANGE/);
    }
    assert.throws(() => referenceValueAt(id, {kind: 'temperature', meanC: nominalC}), /SELECT_NORMATIVE_POINT/);
  }
});

test('сталь 20 воспроизводит восемь точек и рост после 800 °C', () => {
  const at = (meanC: number) => referenceValueAt('steel-20', {kind: 'temperature', meanC});
  assert.deepEqual([0,100,200,300,400,600,800,1200].map(t => at(t).lambdaWmK), [51.9,51.1,48.5,44.4,42.7,35.6,25.9,29.8]);
  assert.equal(at(1000).lambdaWmK, 27.85);
  assert.equal(at(1000).interpolated, true);
  for (const t of [-1, 1201]) assert.throws(() => at(t), /LAMBDA_RANGE/);
  assert.equal(listMaterials().find(c => c.id === 'steel-20')!.maxServiceC, undefined);
});

test('ручные карточки и старые идентификаторы не дают расчётных значений', () => {
  const manualIds = ['sha','shb','mkrv','mkrr-130','mkrv-200','pvo-500','pvtn','bvtm-k','st3sp'];
  const cards = listMaterials();
  assert.deepEqual(cards.filter(c => c.conductivity.kind === 'manual').map(c => c.id), manualIds);
  assert.equal(cards.filter(c => c.conductivity.kind !== 'manual').length, 7);
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  for (const id of manualIds) assert.throws(() => referenceValueAt(id, {kind:'temperature',meanC:25}), /MANUAL_LAMBDA_REQUIRED/);
  for (const id of ['vsn-mkrp-340','tizol-bvtm-k','europolit-sf400','outokumpu-310s-4845','sric-sk34']) {
    assert.throws(() => referenceValueAt(id, {kind:'temperature',meanC:600}), /UNKNOWN_MATERIAL/);
  }
  assert.equal(cards.find(c => c.id === 'mkrk-500')!.family, 'ceramicCardboard');
  assert.deepEqual(cards.slice(0,6).map(c=>c.maxServiceC), [1300,1300,1150,1150,1150,1150]);
  assert.equal(cards.find(c => c.id === 'mkrp-340')!.maxDensityKgM3, 340);
  cards[0].id = 'changed';
  assert.equal(listMaterials()[0].id, 'sht-1-3');
});
