import type { CalculationIssue } from './types.ts'

export const ABSOLUTE_ZERO_C = -273.15

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateNumber(value: unknown, path: string, minimum?: number): CalculationIssue | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { code: 'NON_FINITE', path, message: 'Введите конечное число.' }
  }
  if (minimum !== undefined && value <= minimum) {
    const isTemperature = minimum === ABSOLUTE_ZERO_C
    return {
      code: isTemperature ? 'ABSOLUTE_ZERO' : 'NON_POSITIVE',
      path,
      message: isTemperature ? 'Температура должна быть выше −273,15 °C.' : 'Введите число больше нуля.',
      context: { value, minimum },
    }
  }
}

function validateLayer(layer: unknown, path: string, ids: Set<string>): CalculationIssue | undefined {
  if (!isRecord(layer)) {
    return { code: 'INVALID_INPUT', path, message: 'Ожидаются данные слоя.' }
  }
  const { layerId } = layer
  if (typeof layerId !== 'string' || !layerId.trim()) {
    return { code: 'INVALID_INPUT', path: path + '.layerId', message: 'Укажите идентификатор слоя.' }
  }
  if (ids.has(layerId)) {
    return { code: 'DUPLICATE_LAYER_ID', path: path + '.layerId', layerId, message: 'Идентификаторы слоёв должны различаться.' }
  }
  if (typeof layer.label !== 'string' || !layer.label.trim()) {
    return { code: 'INVALID_INPUT', path: path + '.label', layerId, message: 'Укажите название слоя.' }
  }
  const error = validateNumber(layer.thicknessMm, path + '.thicknessMm', 0)
    ?? validateNumber(layer.manualLambdaWmK, path + '.manualLambdaWmK', 0)
  if (error) {
    return { ...error, layerId }
  }
  ids.add(layerId)
}

export function validateInput(value: unknown, outsideMode: 'manualH' | 'upwardAir' = 'manualH'): CalculationIssue | undefined {
  if (!isRecord(value)) {
    return { code: 'INVALID_INPUT', path: 'input', message: 'Ожидаются данные расчёта.' }
  }
  const { gasC, ambientC, outside, layers, revision } = value
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
    return { code: 'INVALID_INPUT', path: 'revision', message: 'Номер ревизии должен быть целым неотрицательным числом.' }
  }
  const scalarError = validateNumber(gasC, 'gasC', ABSOLUTE_ZERO_C)
    ?? validateNumber(ambientC, 'ambientC', ABSOLUTE_ZERO_C)
    ?? validateNumber(value.insideHWm2K, 'insideHWm2K', 0)
    ?? validateNumber(value.thresholdC, 'thresholdC')
  if (scalarError) return scalarError
  if ((gasC as number) <= (ambientC as number)) {
    return {
      code: 'TEMPERATURE_ORDER',
      path: 'gasC',
      message: 'Температура газа должна быть выше температуры наружного воздуха.',
      context: { gasC: gasC as number, ambientC: ambientC as number },
    }
  }
  if (!isRecord(outside) || outside.mode !== outsideMode) {
    return {
      code: 'UNSUPPORTED_OUTSIDE_MODE',
      path: 'outside.mode',
      message: outsideMode === 'manualH'
        ? 'Для линейного расчёта задайте наружный коэффициент теплоотдачи вручную.'
        : 'Для расчёта по обдуву выберите режим восходящего потока вдоль вертикальной стенки.',
    }
  }
  if (outsideMode === 'manualH') {
    const outsideError = validateNumber(outside.hWm2K, 'outside.hWm2K', 0)
    if (outsideError) return outsideError
  } else {
    const error = validateNumber(outside.heightM, 'outside.heightM', 0)
      ?? validateNumber(outside.speedMps, 'outside.speedMps')
    if (error) return error
    if ((outside.speedMps as number) < 0) {
      return {code: 'INVALID_INPUT', path: 'outside.speedMps', message: 'Скорость воздуха должна быть неотрицательной.'}
    }
    if (outside.verticalPlateUpwardFlowConfirmed !== true) {
      return {code: 'AIR_MODEL_RANGE', path: 'outside.verticalPlateUpwardFlowConfirmed',
        message: 'Подтвердите вертикальную стенку и свободную или восходящую конвекцию вдоль неё.'}
    }
  }
  if (!Array.isArray(layers) || layers.length === 0) {
    return { code: 'NO_LAYERS', path: 'layers', message: 'Добавьте хотя бы один слой.' }
  }
  const ids = new Set<string>()
  for (let index = 0; index < layers.length; index++) {
    const error = validateLayer(layers[index], 'layers.' + index, ids)
    if (error) return error
  }
}
