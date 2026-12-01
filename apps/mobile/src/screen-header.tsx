import { StyleSheet, View } from "react-native";

import { BackButton, Chip } from "./design/components";
import { Text } from "./design/text";
import { space } from "./design/tokens";
import { t } from "./i18n";

export function ScreenHeader({
  title,
  onBack,
  demo = false,
}: {
  title: string;
  onBack: () => void;
  demo?: boolean;
}) {
  return (
    <View testID="screen-header" style={styles.header}>
      <BackButton label={t("common.back")} onPress={onBack} />
      <Text variant="page" heading>
        {title}
      </Text>
      {demo ? <Chip label={t("common.demoBadge")} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s1,
    paddingHorizontal: space.s2,
    paddingVertical: space.s2,
  },
});
