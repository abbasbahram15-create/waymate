import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import {
  Button,
  EmptyState,
  ListItem,
  Avatar,
  Sheet,
  Text,
  TextField,
  useConfirm,
  useToast,
  IconTile,
} from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { formatPhoneInput, toE164 } from "@/features/onboarding/phone-format";
import { noWebOutline } from "@/features/onboarding/web-style";
import { isServiceError } from "@/services/contracts";
import { avatarColors, spacing } from "@/theme/tokens";
import { haptic } from "@/utils/haptics";
import { logger } from "@/utils/logger";

import { Group, SettingsPage } from "../settings/settings-parts";
import {
  addTrustedContact,
  loadTrustedContacts,
  MAX_TRUSTED_CONTACTS,
  removeTrustedContact,
  type TrustedContact,
} from "./trusted-contacts";

export function TrustedContactsScreen() {
  const { t } = useTranslation("safety");
  const f = useFormat();
  const confirm = useConfirm();
  const toast = useToast();
  const [contacts, setContacts] = useState<TrustedContact[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadTrustedContacts().then(setContacts);
  }, []);

  const full = (contacts?.length ?? 0) >= MAX_TRUSTED_CONTACTS;
  const canSave = name.trim().length >= 2 && toE164(phone) !== null;

  const closeForm = () => {
    setAdding(false);
  };

  const save = async () => {
    if (!canSave || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await addTrustedContact({ name, phone });
      setContacts(next);
      haptic("success");
      closeForm();
      toast.show({ message: t("contacts.added"), tone: "success" });
    } catch (e) {
      logger.warn("Saving a contact failed");
      haptic("error");
      const reason = isServiceError(e) ? e.message : "";
      setError(
        reason === "duplicate_contact"
          ? t("contacts.duplicate")
          : reason === "bad_contact"
            ? t("contacts.invalid")
            : t("contacts.failed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (contact: TrustedContact) => {
    const ok = await confirm({
      title: t("contacts.confirmTitle", { name: contact.name }),
      message: t("contacts.confirmMessage"),
      confirmLabel: t("contacts.remove"),
      destructive: true,
    });
    if (!ok) return;
    setContacts(await removeTrustedContact(contact.id));
    toast.show({ message: t("contacts.removed"), tone: "neutral" });
  };

  return (
    <SettingsPage
      title={t("contacts.title")}
      testID="safety-contacts-screen"
      footer={
        contacts && !full ? (
          <Button
            title={t("contacts.add")}
            icon={{ name: "person-add" }}
            size="lg"
            fullWidth
            onPress={() => {
              setName("");
              setPhone("");
              setError(null);
              setAdding(true);
            }}
            testID="contacts-add"
          />
        ) : undefined
      }
    >
      <Text variant="callout" color="textSecondary">
        {t("contacts.private")}
      </Text>
      {contacts && contacts.length === 0 ? (
        <EmptyState
          illustration="safety"
          title={t("contacts.empty.title")}
          message={t("contacts.empty.message")}
        />
      ) : contacts ? (
        <Group footnote={full ? t("contacts.full") : undefined}>
          {contacts.map((c, i) => (
            <ListItem
              key={c.id}
              title={c.name}
              subtitle={f.phone(c.phone)}
              leading={
                <Avatar
                  name={c.name}
                  color={avatarColors[i % avatarColors.length]}
                  size={40}
                />
              }
              trailing={
                <IconTile icon={{ name: "trash" }} tone="neutral" size={32} />
              }
              onPress={() => void remove(c)}
              accessibilityHint={t("contacts.remove")}
              testID={`contact-${c.id}`}
            />
          ))}
        </Group>
      ) : null}

      <Sheet
        visible={adding}
        onClose={closeForm}
        title={t("contacts.add")}
        snap="auto"
        footer={
          <Button
            title={t("contacts.save")}
            onPress={() => void save()}
            loading={busy}
            disabled={!canSave}
            fullWidth
            testID="contacts-save"
          />
        }
      >
        <View style={styles.form}>
          <TextField
            label={t("contacts.name")}
            value={name}
            onChangeText={setName}
            placeholder={t("contacts.namePlaceholder")}
            maxLength={40}
            autoFocus
            inputStyle={noWebOutline}
            testID="contacts-name"
          />
          <TextField
            label={t("contacts.phone")}
            value={phone}
            onChangeText={(v) => setPhone(formatPhoneInput(v))}
            placeholder="770 123 4567"
            keyboardType="phone-pad"
            direction="ltr"
            error={error}
            inputStyle={noWebOutline}
            testID="contacts-phone"
          />
        </View>
      </Sheet>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md, paddingBottom: spacing.md },
});
