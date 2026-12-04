import { getRuntime } from './runtime.mjs';
import { serveResource } from './resource.mjs';

export function teamReadResource(request) {
  return serveResource(request, getRuntime());
}
