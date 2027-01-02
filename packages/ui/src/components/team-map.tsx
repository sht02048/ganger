import * as stylex from "@stylexjs/stylex";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { cx } from "../cx";
import { breakpoints, colors, fontSize, fontWeight, radius, size, space } from "../tokens.stylex";
import { AGENT_STATE_TONES, type AgentRowState } from "./agent-avatar";
import { focusStyles } from "./focus";
import { toneDotStyles } from "./status-dot";
import { VisuallyHidden } from "./visually-hidden";

const CENTER = 50;
const REACH_X = 36;
const REACH_Y = 38;
const ONE_RING = 8;
const INNER_RING = 0.5;

export interface TeamMapProps {
  label: string;
  caption: string;
  nodes: ReadonlyArray<{ name: string; state: AgentRowState; stateLabel: string }>;
  links: ReadonlyArray<{
    between: readonly [string, string];
    count: number;
    recent: boolean;
    label: string;
  }>;
  selected: string | null;
  onSelect: (name: string) => void;
}

export function teamLinkWidth(count: number): number {
  return Math.min(6, 0.6 + Math.sqrt(count) * 0.6);
}

export function TeamMap({ label, caption, nodes, links, selected, onSelect }: TeamMapProps) {
  const places = new Map(
    nodes.map(({ name }, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / nodes.length;
      const reach = nodes.length > ONE_RING && index % 2 === 1 ? INNER_RING : 1;
      return [
        name,
        {
          x: CENTER + reach * REACH_X * Math.cos(angle),
          y: CENTER + reach * REACH_Y * Math.sin(angle),
        },
      ];
    }),
  );
  return (
    <div role="group" aria-label={label} data-team-map="" {...stylex.props(styles.map)}>
      <p {...stylex.props(styles.caption)}>{caption}</p>
      <div {...stylex.props(styles.field)}>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          {...stylex.props(styles.lines)}
        >
          {links.map(({ between: [from, to], count, recent }) => {
            const start = places.get(from);
            const end = places.get(to);
            return start === undefined || end === undefined ? null : (
              <line
                key={`${from} ${to}`}
                data-team-link={`${from} ${to}`}
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                strokeWidth={teamLinkWidth(count)}
                vectorEffect="non-scaling-stroke"
                {...stylex.props(styles.line, recent && styles.lineRecent)}
              />
            );
          })}
        </svg>
        {nodes.map(({ name, state, stateLabel }) => {
          const place = places.get(name);
          return place === undefined ? null : (
            <SdkButton
              key={name}
              data-map-agent={name}
              aria-pressed={selected === name}
              onClick={() => onSelect(name)}
              style={{ left: `${place.x}%`, top: `${place.y}%` }}
              className={cx(
                styles.node,
                selected === name && styles.nodeSelected,
                focusStyles.ringInset,
              )}
            >
              <span {...stylex.props(styles.nodeName)}>
                <span
                  aria-hidden="true"
                  {...stylex.props(...toneDotStyles(AGENT_STATE_TONES[state]))}
                />
                <span {...stylex.props(styles.nodeText)}>{name}</span>
              </span>
              <span {...stylex.props(styles.nodeState)}>{stateLabel}</span>
            </SdkButton>
          );
        })}
      </div>
      <VisuallyHidden>
        <ul>
          {links.map(({ between, label: text }) => (
            <li key={between.join(" ")}>{text}</li>
          ))}
        </ul>
      </VisuallyHidden>
    </div>
  );
}

const styles = stylex.create({
  map: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
    padding: { default: space.s6, [breakpoints.teamStacked]: space.s4 },
    overflow: "hidden",
  },
  caption: { margin: 0, color: colors.textTertiary, fontSize: fontSize.small },
  field: { position: "relative", flexGrow: 1, minHeight: 0 },
  lines: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  line: { stroke: colors.borderStrong },
  lineRecent: { stroke: colors.textTertiary },
  node: {
    position: "absolute",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    minHeight: size.touchRow,
    maxWidth: "34%",
    paddingBlock: space.px6,
    paddingInline: space.s3,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.borderDefault,
    borderRadius: radius.control,
    backgroundColor: {
      default: colors.bgRaised,
      ":hover": { default: null, "@media (hover: hover)": colors.bgRaisedHover },
    },
    color: colors.textPrimary,
    font: "inherit",
    fontSize: fontSize.ui,
    cursor: "pointer",
    transform: "translate(-50%, -50%)",
  },
  nodeSelected: { borderColor: colors.borderSelected, backgroundColor: colors.bgSelected },
  nodeName: {
    display: "flex",
    alignItems: "center",
    gap: space.px6,
    maxWidth: "100%",
    minWidth: 0,
    fontWeight: fontWeight.medium,
  },
  nodeText: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  nodeState: { color: colors.textTertiary, fontSize: fontSize.small },
});
