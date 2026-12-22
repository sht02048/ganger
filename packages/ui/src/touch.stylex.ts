import * as stylex from "@stylexjs/stylex";

export const touch = stylex.defineVars({
  targetContent: { default: "none", "@media (pointer: coarse)": "''" },
  targetMin: { default: "0px", "@media (pointer: coarse)": "44px" },
});
