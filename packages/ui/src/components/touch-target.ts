import * as stylex from "@stylexjs/stylex";
import { touch } from "../touch.stylex";

export const touchTargetStyles = stylex.create({
  coarse: {
    position: "relative",
    "::before": {
      content: touch.targetContent,
      position: "absolute",
      top: "50%",
      left: "50%",
      width: `max(100%, ${touch.targetMin})`,
      height: `max(100%, ${touch.targetMin})`,
      transform: "translate(-50%, -50%)",
    },
  },
});
