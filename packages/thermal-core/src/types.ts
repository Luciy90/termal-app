export interface LayerInput {
  layerId: string
  label: string
  thicknessMm: number
  manualLambdaWmK: number
}

export interface CalculationInput {
  revision: number
  gasC: number
  ambientC: number
  insideHWm2K: number
  outside: { mode: 'manualH'; hWm2K: number }
  thresholdC: number
  layers: readonly LayerInput[]
}

export interface ProfileNode {
  xMm: number
  temperatureC: number
}

export interface LayerResult extends LayerInput {
  resistanceM2KW: number
  startXmm: number
  endXmm: number
  hotC: number
  coldC: number
  meanC: number
  dropK: number
}

export interface CalculationResult {
  revision: number
  methodVersion: 'linear-1'
  insideHWm2K: number
  outsideHWm2K: number
  rInsideM2KW: number
  rWallM2KW: number
  rOutsideM2KW: number
  rTotalM2KW: number
  heatFluxWm2: number
  hotSurfaceC: number
  outerSurfaceC: number
  thresholdC: number
  thresholdExceeded: boolean
  insideFilmDropK: number
  outsideFilmDropK: number
  layers: LayerResult[]
  nodes: ProfileNode[]
  balance: {
    energyResidualK: number
    outerSurfaceResidualK: number
    toleranceK: number
  }
}

export interface CalculationIssue {
  code:
    | 'INVALID_INPUT'
    | 'NON_FINITE'
    | 'NON_POSITIVE'
    | 'ABSOLUTE_ZERO'
    | 'TEMPERATURE_ORDER'
    | 'NO_LAYERS'
    | 'DUPLICATE_LAYER_ID'
    | 'UNSUPPORTED_OUTSIDE_MODE'
    | 'AIR_MODEL_RANGE'
    | 'NO_CONVERGENCE'
    | 'NUMERIC_RANGE'
    | 'INDISTINGUISHABLE_NODE'
    | 'BALANCE_ERROR'
  path: string
  message: string
  layerId?: string
  context?: Record<string, number>
}

export type CalculationOutcome =
  | { ok: true; result: CalculationResult }
  | { ok: false; error: CalculationIssue }


export type AirCalculationInput = Omit<CalculationInput, 'outside'> & {
  outside: {
    mode: 'upwardAir'
    speedMps: number
    heightM: number
    verticalPlateUpwardFlowConfirmed: boolean
  }
}
