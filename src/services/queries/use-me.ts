import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { services } from '@/services';
import type { Me, UpdateMeInput } from '../types';
import { qk } from './query-keys';
import { useSignedIn } from './session';

/** The signed-in user (private fields included). */
export function useMe() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.me(), queryFn: () => services.profile.getMe(), enabled: signedIn });
}

export function useUpdateMe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateMeInput) => services.profile.updateMe(patch),
    onSuccess: (me: Me) => {
      client.setQueryData(qk.me(), me);
      // My public profile (name, avatar colour) shows in chats and bookings too.
      void client.invalidateQueries({ queryKey: qk.profile(me.id) });
    },
  });
}
