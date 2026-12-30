import type { AircraftHandles, CreateAircraftOptions } from '../shared/contracts';
import { createAircraft as createAircraftImpl } from './createAircraft';

export function createAircraft(options?: CreateAircraftOptions): AircraftHandles {
  return createAircraftImpl(options);
}

export type { AircraftHandles, CreateAircraftOptions };
