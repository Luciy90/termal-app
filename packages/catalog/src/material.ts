export const families = {
  fireclay: 'Шамот',
  ceramicBoard: 'Муллитокремнеземистые плиты',
  ceramicCardboard: 'Муллитокремнезёмистый картон',
  ceramicFibre: 'Муллитокремнеземистая вата',
  vermiculiteBoard: 'Вермикулитовые плиты',
  basaltCardboard: 'Базальтовый картон',
  steel: 'Стальной кожух',
} as const;

export type Family = keyof typeof families;
export interface LambdaPoint {
  readonly temperatureC: number;
  readonly lambdaWmK: number;
}

export type LambdaModel =
  | { readonly kind: 'constant'; readonly lambdaWmK: number }
  | { readonly kind: 'table'; readonly points: readonly LambdaPoint[] }
  | { readonly kind: 'linear'; readonly interceptWmK: number; readonly slopeWmKPerC: number;
      readonly minC: number; readonly maxC: number };

export interface MaterialCard {
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly family: Family | 'custom';
  readonly densityKgM3?: number;
  readonly conditions?: string;
  readonly direction?: string;
  readonly maxServiceC?: number;
  readonly model: LambdaModel;
  readonly source:
    | { readonly kind: 'user'; readonly note?: string }
    | { readonly kind: 'datasheet' | 'historical-reference'; readonly publisher: string; readonly title: string;
        readonly url: string; readonly locator: string };
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0;
}

function validC(value: number) {
  return Number.isFinite(value) && value > -273.15;
}

function linearValue(model: Extract<LambdaModel, {kind: 'linear'}>, temperatureC: number) {
  return model.interceptWmK + model.slopeWmKPerC * temperatureC;
}

export function validateModel(model: LambdaModel): void {
  switch (model.kind) {
    case 'constant':
      if (positive(model.lambdaWmK)) return;
      break;
    case 'table': {
      let lastC = -Infinity;
      if (model.points.length < 2) break;
      for (const point of model.points) {
        if (!validC(point.temperatureC) || point.temperatureC <= lastC || !positive(point.lambdaWmK)) {
          throw new RangeError('INVALID_LAMBDA_MODEL');
        }
        lastC = point.temperatureC;
      }
      return;
    }
    case 'linear':
      if (validC(model.minC) && validC(model.maxC) && model.minC < model.maxC &&
          positive(linearValue(model, model.minC)) && positive(linearValue(model, model.maxC))) return;
  }
  throw new RangeError('INVALID_LAMBDA_MODEL');
}

/** Returns W/(m·K). Never extrapolates a table or linear fit. */
export function lambdaAt(model: LambdaModel, temperatureC?: number): number {
  validateModel(model);
  if (model.kind === 'constant') return model.lambdaWmK;
  if (temperatureC === undefined || !validC(temperatureC)) throw new RangeError('LAMBDA_RANGE');
  if (model.kind === 'linear') {
    if (temperatureC < model.minC || temperatureC > model.maxC) throw new RangeError('LAMBDA_RANGE');
    return linearValue(model, temperatureC);
  }
  if (temperatureC < model.points[0].temperatureC) throw new RangeError('LAMBDA_RANGE');
  const upper = model.points.findIndex(point => point.temperatureC >= temperatureC);
  if (upper < 0) throw new RangeError('LAMBDA_RANGE');
  const right = model.points[upper];
  if (right.temperatureC === temperatureC) return right.lambdaWmK;
  const left = model.points[upper - 1];
  const fraction = (temperatureC - left.temperatureC) / (right.temperatureC - left.temperatureC);
  return left.lambdaWmK + fraction * (right.lambdaWmK - left.lambdaWmK);
}

export function createCustomMaterial(id: string, name: string, lambdaWmK: number, note?: string): MaterialCard {
  if (!id.trim() || !name.trim()) throw new RangeError('INVALID_MATERIAL_IDENTITY');
  const model: LambdaModel = {kind: 'constant', lambdaWmK};
  validateModel(model);
  return {id: id.trim(), name: name.trim(), revision: 1, family: 'custom', model,
    source: {kind: 'user', note}};
}
