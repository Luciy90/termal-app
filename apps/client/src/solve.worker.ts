import {calculateLinear, calculateWithAir} from '@termal/thermal-core'
import type {AirCalculationInput, CalculationInput} from '@termal/thermal-core'

export type WallInput = CalculationInput | AirCalculationInput
export type WallOutcome = ReturnType<typeof calculateLinear> | ReturnType<typeof calculateWithAir>
export type WallResult = Extract<WallOutcome, {ok: true}>['result']

self.onmessage = (event: MessageEvent<WallInput>) => {
  const input = event.data
  const outcome = input.outside.mode === 'manualH' ? calculateLinear(input) : calculateWithAir(input)
  self.postMessage(outcome)
}
