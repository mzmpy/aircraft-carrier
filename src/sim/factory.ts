import type { SimEngine, SimEngineOptions } from '../shared/contracts';
import { SimEngineImpl } from './SimEngine';

/** Create the deterministic P2 6-DOF simulation engine (see docs/flight-model.md). */
export function createSimEngine(options?: SimEngineOptions): SimEngine {
  return new SimEngineImpl(options);
}
