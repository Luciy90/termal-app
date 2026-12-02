import {lambdaAt} from './material.ts';
import type {Family, LambdaModel} from './material.ts';

export const materialsCatalogVersion = '2026-12-01.2';

type UpperLimit = {nominalC: number; toleranceC: number; maxLambdaWmK: number};
type Conductivity =
  | {kind: 'upper-limits'; points: UpperLimit[]}
  | Extract<LambdaModel, {kind: 'table'}>
  | {kind: 'manual'};

export interface CatalogCard {
  id: string;
  name: string;
  family: Family;
  source: string;
  conductivity: Conductivity;
  minServiceC?: number;
  maxServiceC?: number;
  maxDensityKgM3?: number;
  densityRangeKgM3?: [number, number];
  note?: string;
}

const lightBrick = 'ГОСТ 5040-2015, табл. 3';
const ceramic = 'ГОСТ 23619-2024, табл. 3';
function ceiling(nominalC: number, maxLambdaWmK: number): UpperLimit {
  return {nominalC, toleranceC: 25, maxLambdaWmK};
}

function brick(id: string, name: string, low: number, high: number, maxServiceC: number): CatalogCard {
  return {id, name, family: 'fireclay', source: lightBrick, maxServiceC,
    conductivity: {kind: 'upper-limits', points: [ceiling(350, low), ceiling(650, high)]}};
}

const manual = {kind: 'manual'} as const;
const cards: CatalogCard[] = [
  brick('sht-1-3', 'ШТ-1,3', 0.60, 0.70, 1300),
  brick('sht-1-0', 'ШТ-1,0', 0.50, 0.60, 1300),
  brick('sht-0-4', 'ШТ-0,4', 0.20, 0.25, 1150),
  {id: 'mkrp-340', name: 'МКРП-340', family: 'ceramicBoard', source: ceramic,
    maxServiceC: 1150, maxDensityKgM3: 340, conductivity: {kind: 'upper-limits', points: [ceiling(600, 0.23)]}},
  {id: 'mkrp-450', name: 'МКРП-450', family: 'ceramicBoard', source: ceramic,
    maxServiceC: 1150, conductivity: {kind: 'upper-limits', points: [ceiling(600, 0.28)]}},
  {id: 'mkrk-500', name: 'МКРК-500', family: 'ceramicCardboard', source: ceramic,
    maxServiceC: 1150, conductivity: {kind: 'upper-limits', points: [ceiling(600, 0.16)]}},
  {id: 'steel-20', name: 'Лист стали 20', family: 'steel', source: 'Бухмиров, табл. П.1.7',
    conductivity: {kind: 'table', points: [
      {temperatureC: 0, lambdaWmK: 51.9}, {temperatureC: 100, lambdaWmK: 51.1},
      {temperatureC: 200, lambdaWmK: 48.5}, {temperatureC: 300, lambdaWmK: 44.4},
      {temperatureC: 400, lambdaWmK: 42.7}, {temperatureC: 600, lambdaWmK: 35.6},
      {temperatureC: 800, lambdaWmK: 25.9}, {temperatureC: 1200, lambdaWmK: 29.8},
    ]}, note: 'Справочная таблица учебника для стали 20.'},
  ...['ША', 'ШБ'].map((name, i): CatalogCard => ({id: ['sha', 'shb'][i], name, family: 'fireclay',
    conductivity: manual, source: 'ГОСТ 390-2018', note: 'Введите λ по паспорту конкретного изделия.'})),
  ...[['mkrv', 'МКРВ (вата)'], ['mkrr-130', 'МКРР-130 (рулон)'], ['mkrv-200', 'МКРВ-200 (войлок)']]
    .map(([id, name]): CatalogCard => ({id, name, family: 'ceramicFibre', source: ceramic,
      conductivity: manual, maxServiceC: 1150})),
  ...[['pvo-500', 'ПВО-500'], ['pvtn', 'ПВТН']].map(([id, name]): CatalogCard =>
    ({id, name, family: 'vermiculiteBoard', conductivity: manual, source: 'Требуется паспорт изделия с ТУ и датой'})),
  {id: 'bvtm-k', name: 'БВТМ-К без обкладки', family: 'basaltCardboard', conductivity: manual,
    source: 'ТИЗОЛ, ТУ 23.99.19-028-08621635-2021', minServiceC: -200, maxServiceC: 700,
    densityRangeKgM3: [44, 80], note: 'Введите λ при ожидаемой средней температуре. Картон без фольги.'},
  {id: 'st3sp', name: 'Лист Ст3сп', family: 'steel', conductivity: manual, source: 'Требуется отдельная таблица Ст3сп'},
];

export function listMaterials(): CatalogCard[] {
  return structuredClone(cards);
}

export type CatalogChoice =
  | {kind: 'temperature'; meanC: number}
  | {kind: 'select-upper-limit'; nominalC: number; meanC: number};

/** Resolve against the active edition, including when a caller has an older snapshot. */
export function referenceValueAt(id: string, choice: CatalogChoice) {
  const card = cards.find(item => item.id === id);
  if (!card) throw new RangeError('UNKNOWN_MATERIAL');
  const model = card.conductivity;
  const provenance = {id, catalogVersion: materialsCatalogVersion, source: card.source, meanC: choice.meanC};
  if (model.kind === 'manual') throw new RangeError('MANUAL_LAMBDA_REQUIRED');
  if (model.kind === 'table') {
    if (choice.kind !== 'temperature') throw new RangeError('EXPECTED_TABLE_TEMPERATURE');
    return {...provenance, valueType: 'tabulated' as const, lambdaWmK: lambdaAt(model, choice.meanC),
      interpolated: !model.points.some(point => point.temperatureC === choice.meanC)};
  }
  if (choice.kind !== 'select-upper-limit') throw new RangeError('SELECT_NORMATIVE_POINT');
  const point = model.points.find(item => item.nominalC === choice.nominalC);
  if (!point || !Number.isFinite(choice.meanC) || Math.abs(choice.meanC - point.nominalC) > point.toleranceC) {
    throw new RangeError('LAMBDA_RANGE');
  }
  return {...provenance, valueType: 'upper-limit' as const, lambdaWmK: point.maxLambdaWmK,
    nominalC: point.nominalC, toleranceC: point.toleranceC, interpolated: false};
}
