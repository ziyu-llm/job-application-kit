import type { EngineApi, EngineOptions } from '../contracts';
import { createEngine } from '../engine';

export function getEngine(options: EngineOptions): EngineApi {
  return createEngine(options);
}
