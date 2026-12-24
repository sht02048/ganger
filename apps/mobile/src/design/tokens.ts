export const colors = {
  bgCanvas: "#090909",
  bgCard: "#101010",
  bgRaised: "#181818",
  bgControl: "#1e1e1e",
  bgSelected: "#222222",
  backdrop: "#02020299",

  borderSubtle: "#181818",
  borderDefault: "#2a2a2a",
  borderSelected: "#717171",

  switchTrack: "#414141",
  switchThumb: "#f5f5f5",
  meterFill: "#868686",
  meterTrack: "#262626",

  textPrimary: "#f6f5f3",
  textSecondary: "#bfbdbb",
  textTertiary: "#999895",
  textDisabled: "#646361",
  textOnAccent: "#090909",
  textOnProblem: "#090909",

  accent: "#ffbb49",
  accentText: "#fec766",

  answer: "#be9df7",
  answerSoft: "#33244b",
  check: "#5edada",
  checkSoft: "#023536",
  problem: "#f97770",
  problemSoft: "#481b19",
  problemBorder: "#f9777073",
  progress: "#68ca80",
  progressSoft: "#11331b",
  merged: "#6cb2ec",
  mergedSoft: "#0f304a",
  idle: "#a4a4a4",
  idleSoft: "#262626",
} as const;

export const glass = {
  solidFace: colors.bgCard,
  solidBorder: colors.borderDefault,
  solidLens: colors.bgSelected,
  glassLens: "#ffffff1f",
  edgeFade: [colors.bgCanvas, `${colors.bgCanvas}00`],
  bottomEdgeFade: [`${colors.bgCanvas}00`, `${colors.bgCanvas}d9`],
} as const;

export const floatingBar = {
  height: 62,
  radius: 31,
  inset: 6,
  fadeHeight: 120,
} as const;

export const shadow = {
  color: "#000000",
  opacity: 0.5,
} as const;

export const brandArt = {
  body: "#f5f5f5",
  brim: "#ffbb49",
  eye: "#060606",
  snore: "#929292",
} as const;

export const brandColors = {
  ink: "#090909",
  paper: "#f6f5f3",
  gangerYellow: "#ffbb49",
} as const;

export const radius = {
  card: 10,
  button: 8,
  sheet: 16,
  cameraFrame: 10,
  pill: 6,
  full: 9999,
} as const;

export const space = {
  px2: 2,
  px6: 6,
  s1: 4,
  s2: 8,
  s3: 12,
  s4: 16,
  s5: 20,
  s6: 24,
  s8: 32,
} as const;

export const screen = {
  margin: space.s5,
} as const;

export const size = {
  touchTarget: 44,
  chipRow: 22,
  splitDividerInset: 10,
  splitMenuIcon: 12,
  linkIcon: 12,
  backIcon: 24,
  dot: 6,
  badge: 18,
  radioMark: 18,
  mascot: 112,
  brandMascot: 36,
  wordmarkHeight: 20,
  stepNumber: 28,
  primaryAction: 52,
  buttonIcon: 22,
  meterHeight: 4,
  sheetHandleWidth: 36,
  sheetHandleHeight: 4,
  switchWidth: 44,
  switchHeight: 26,
  switchThumb: 20,
  menuIcon: 18,
  linkButton: 36,
  tabIcon: 24,
  tabItem: 48,
  iconButtonIcon: 22,
  issueDot: 8,
  choiceChip: 32,
  brandMark: 22,
  linkCard: 58,
  checkMark: 20,
  listNumber: 20,
  checkIcon: 14,
  listRow: 48,
  chevron: 12,
  segmentItem: 32,
  segmentDot: 7,
  definitionLabel: 92,
  cancelSlot: 96,
  answerRow: 60,
  kindIcon: 24,
  kindGlyph: 14,
  composerMax: 104,
} as const;

export const fontFamily = {
  regular: "Pretendard-Regular",
  medium: "Pretendard-Medium",
  semibold: "Pretendard-SemiBold",
} as const;

export const fontSize = {
  largeTitle: 34,
  page: 22,
  headline: 21,
  panel: 17,
  choice: 16,
  body: 15,
  control: 14,
  ui: 13,
  small: 12,
} as const;

export const lineHeight = {
  largeTitle: 41,
  page: 28,
  headline: 28,
  panel: 24,
  choice: 22,
  body: 21,
  control: 20,
  ui: 18,
  small: 16,
} as const;

export const letterSpacing = {
  largeTitle: -0.6,
} as const;

export const maxFontScale = {
  largeTitle: 1.7,
  badge: 1.3,
  control: 1.5,
} as const;

export const motion = {
  pressDelay: 100,
  sheetSwipeOut: 250,
} as const;

const topActionTop = 18;

export const topChrome = {
  contentTop: space.s3,
  eyebrowHeight: 32,
  actionTop: topActionTop,
  fadeHeight: topActionTop + size.touchTarget + space.s4,
  fadeDistance: space.s4,
} as const;
