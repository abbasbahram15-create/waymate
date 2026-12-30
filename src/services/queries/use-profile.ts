import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { services } from '@/services';
import type { ID, ReportUserReason } from '../types';
import { qk } from './query-keys';
import { useSignedIn } from './session';

/** Another user's public profile (`null` id = disabled). */
export function usePublicProfile(userId: ID | null | undefined) {
  return useQuery({
    queryKey: qk.profile(userId ?? ''),
    queryFn: () => services.profile.getPublicProfile(userId as ID),
    enabled: !!userId,
  });
}

export function useBlockedUsers() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: qk.blocked(), queryFn: () => services.profile.listBlocked(), enabled: signedIn });
}

/** Blocking hides the person's chats, reports and trips: refresh everything they could appear in. */
function useAfterBlockChange() {
  const client = useQueryClient();
  return (userId: ID) => {
    void client.invalidateQueries({ queryKey: qk.blocked() });
    void client.invalidateQueries({ queryKey: qk.profile(userId) });
    void client.invalidateQueries({ queryKey: qk.chat() });
    void client.invalidateQueries({ queryKey: qk.reports() });
    void client.invalidateQueries({ queryKey: qk.drivers() });
  };
}

export function useBlockUser() {
  const refresh = useAfterBlockChange();
  return useMutation({
    mutationFn: (userId: ID) => services.profile.block(userId),
    onSuccess: (_void, userId) => refresh(userId),
  });
}

export function useUnblockUser() {
  const refresh = useAfterBlockChange();
  return useMutation({
    mutationFn: (userId: ID) => services.profile.unblock(userId),
    onSuccess: (_void, userId) => refresh(userId),
  });
}

export function useReportUser() {
  return useMutation({
    mutationFn: (input: { userId: ID; reason: ReportUserReason; details?: string }) =>
      services.profile.reportUser(input.userId, input.reason, input.details),
  });
}
