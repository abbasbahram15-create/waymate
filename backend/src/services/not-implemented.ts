/** Placeholder for a method whose server implementation is not written yet. */
import { ServiceError } from '@/services/contracts';

import type { Handler, HandlerAuth } from '../rpc/registry';

export function notImplemented<R>(auth: HandlerAuth = 'user'): Handler<R> {
  return {
    auth,
    run: async () => {
      throw new ServiceError('unknown', 'Not implemented yet');
    },
  };
}
