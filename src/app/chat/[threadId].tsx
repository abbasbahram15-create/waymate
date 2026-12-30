import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";

import { EmptyState, Screen } from "@/components/ui";
import { ChatScreen } from "@/features/chat/chat-screen";
import { idParam } from "@/utils/id-param";

export default function ChatRoute() {
  const { t } = useTranslation("errors");
  const { t: tc } = useTranslation("common");
  const params = useLocalSearchParams<{ threadId?: string | string[] }>();
  const threadId = idParam(params.threadId);
  if (!threadId) {
    return (
      <Screen>
        <EmptyState
          illustration="error"
          title={t("title.generic")}
          message={t("not_found")}
          action={{ label: tc("actions.back"), onPress: () => router.back() }}
        />
      </Screen>
    );
  }
  return <ChatScreen threadId={threadId} />;
}
