import { getRuntime } from './runtime.mjs';
import { serveResource } from './resource.mjs';

export function syntheticResource(request) {
  return serveResource(request, getRuntime());
}
