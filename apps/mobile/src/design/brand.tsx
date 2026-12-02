import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { brandArt, colors, size } from "./tokens";
import { WORDMARK } from "./wordmark";

const MASCOT_BODY = "M20 58a30 30 0 0 1 60 0v8a14 14 0 0 1-14 14H34a14 14 0 0 1-14-14z";
const MASCOT_BRIM = "M16 46h56a10 10 0 0 1 10 10H26a10 10 0 0 1-10-10z";

export const DEFAULT_MASCOT_ART = {
  body: MASCOT_BODY,
  brim: MASCOT_BRIM,
  wink: "M57 66.5q5-5 10 0",
  eye: { cx: 38, cy: 66, r: 4.3 },
} as const;

export function BrandMascot() {
  return (
    <View testID="mascot-default" aria-hidden>
      <Svg width={size.brandMascot} height={size.brandMascot} viewBox="0 0 100 100">
        <Path d={DEFAULT_MASCOT_ART.body} fill={brandArt.body} />
        <Path d={DEFAULT_MASCOT_ART.brim} fill={brandArt.brim} />
        <Circle
          cx={DEFAULT_MASCOT_ART.eye.cx}
          cy={DEFAULT_MASCOT_ART.eye.cy}
          r={DEFAULT_MASCOT_ART.eye.r}
          fill={brandArt.eye}
        />
        <Path
          d={DEFAULT_MASCOT_ART.wink}
          fill="none"
          stroke={brandArt.eye}
          strokeWidth={3.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

export function Wordmark({ label }: { label: string }) {
  const width = (size.wordmarkHeight * WORDMARK.width) / WORDMARK.height;
  return (
    <View testID="wordmark" accessible role="img" aria-label={label}>
      <Svg
        width={width}
        height={size.wordmarkHeight}
        viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`}
      >
        <Path d={WORDMARK.path} fill={colors.textPrimary} />
      </Svg>
    </View>
  );
}

export type BrandMarkName = "linear" | "github";

const BRAND_MARKS: Record<BrandMarkName, { viewBox: string; path: string }> = {
  linear: {
    viewBox: "0 0 100 100",
    path: "M1.2 61.5c-.2-1 1-1.6 1.7-.9l36.5 36.5c.7.7.1 1.9-.9 1.7C20 94.7 5.3 80 1.2 61.5ZM0 46.9c0 .3.1.6.3.8l52 52c.2.2.5.3.8.3 2.4-.1 4.7-.4 7-.9.8-.2 1.1-1.2.5-1.8L2.7 39.4c-.6-.6-1.6-.3-1.8.5-.5 2.3-.8 4.6-.9 7Zm4.2-17.2c-.2.4-.1.9.2 1.2l64.7 64.7c.3.3.8.4 1.2.2 1.8-.8 3.5-1.7 5.1-2.7.5-.3.6-1.1.2-1.5L8.4 24.4c-.4-.4-1.2-.3-1.5.2-1 1.6-1.9 3.3-2.7 5.1Zm8.5-11.6c-.4-.4-.4-1 0-1.4C21.8 6.4 35.2 0 50.1 0 77.7 0 100 22.3 100 49.9c0 14.9-6.4 28.3-16.7 37.4-.4.4-1 .4-1.4 0L12.7 18.1Z",
  },
  github: {
    viewBox: "0 0 16 16",
    path: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z",
  },
};

export function BrandMark({ name }: { name: BrandMarkName }) {
  const mark = BRAND_MARKS[name];
  return (
    <Svg
      testID={`brand-mark-${name}`}
      width={size.brandMark}
      height={size.brandMark}
      viewBox={mark.viewBox}
      aria-hidden
    >
      <Path d={mark.path} fill={colors.textPrimary} />
    </Svg>
  );
}

export const RESTING_MASCOT_PATHS = {
  body: MASCOT_BODY,
  brim: MASCOT_BRIM,
  eyes: "M33 66q5 4 10 0M57 66q5 4 10 0",
  snoreLarge: "M79 30h7l-7 8h7",
  snoreSmall: "M89 17h5l-5 6h5",
} as const;

export function RestingMascot() {
  return (
    <View testID="mascot-resting" aria-hidden>
      <Svg width={size.mascot} height={size.mascot} viewBox="0 0 100 100">
        <Path d={RESTING_MASCOT_PATHS.body} fill={brandArt.body} />
        <Path d={RESTING_MASCOT_PATHS.brim} fill={brandArt.brim} />
        <Path
          d={RESTING_MASCOT_PATHS.eyes}
          fill="none"
          stroke={brandArt.eye}
          strokeWidth={3.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d={RESTING_MASCOT_PATHS.snoreLarge}
          fill="none"
          stroke={brandArt.snore}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d={RESTING_MASCOT_PATHS.snoreSmall}
          fill="none"
          stroke={brandArt.snore}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}
