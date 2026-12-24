import { StyleSheet, View } from "react-native";

import { BackButton, Chip } from "./design/components";
import { Text } from "./design/text";
import { maxFontScale, screen, space } from "./design/tokens";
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
      <View testID="screen-title" style={styles.title}>
        <Text variant="largeTitle" heading maxFontSizeMultiplier={maxFontScale.largeTitle}>
          {title}
        </Text>
        {demo ? <Chip label={t("common.demoBadge")} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.s1, paddingHorizontal: screen.margin },
  title: { flexDirection: "row", alignItems: "center", gap: space.s2 },
});
