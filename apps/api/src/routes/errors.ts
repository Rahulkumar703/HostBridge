import type { ApiError } from '@hostbridge/shared';

/** Every error answer has this shape. Messages are generic: no echo of input, no detail. */
export function errorBody(code: ApiError['error']['code'], message: string): ApiError {
  return { error: { code, message } };
}
