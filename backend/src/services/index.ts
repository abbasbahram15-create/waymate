/** All API methods, by service (`<service>.<method>`). */
import { buildRegistry, type Registry } from '../rpc/registry';
import { authHandlers } from './auth';
import { chatHandlers } from './chat';
import { presenceHandlers } from './presence';
import { profileHandlers } from './profile';
import { realtimeHandlers } from './realtime';
import { reportsHandlers } from './reports';
import { ridesHandlers } from './rides';

export function createRegistry(): Registry {
  return buildRegistry({
    auth: authHandlers,
    profile: profileHandlers,
    reports: reportsHandlers,
    presence: presenceHandlers,
    rides: ridesHandlers,
    chat: chatHandlers,
    realtime: realtimeHandlers,
  });
}
