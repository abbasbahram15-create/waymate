import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { EmptyState, Screen } from "@/components/ui";

/** What a rides route shows when its id param is not a valid id (a mangled deep link): the usual not-found state. */
export function InvalidIdScreen() {
  const { t } = useTranslation("errors");
  const { t: tc } = useTranslation("common");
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
