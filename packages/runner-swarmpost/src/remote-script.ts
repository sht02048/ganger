import { toRemoteCommand } from "@ganger/runner-orca";
import { DEFAULT_SWARMPOST_PATH } from "./config.js";

const SWARMPOST_MISSING_MARK = "@@ganger-swarmpost-missing";
const SWARMPOST_MISSING_WITH_HOMEBREW_MARK = `${SWARMPOST_MISSING_MARK} homebrew`;
const NPM_PREFIX_MARK = "@@ganger-npm-prefix";
const LOGIN_NODE_MARK = "@@ganger-login-node";
export const NODE_NOT_USED = "not-used";
export const NODE_MISSING = "missing";

const ADD_FIXED_DIRS = [
  'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"',
  "export PATH",
];

const ASK_LOGIN_SHELL = `echo ${NPM_PREFIX_MARK}; npm prefix -g; echo ${LOGIN_NODE_MARK}; command -v node`;

const lineAfter = (mark: string) => `printf '%s\\n' "$login" | sed -n '/^${mark}$/{n;p;}'`;

const USE_SWARMPOST = [
  "configured=$1",
  "shift",
  ...ADD_FIXED_DIRS,
  'found=$(command -v "$configured" 2>/dev/null) || found=""',
  `if [ -z "$found" ] && [ "$configured" = ${DEFAULT_SWARMPOST_PATH} ]; then`,
  `  login=$("\${SHELL:-/bin/sh}" -lc '${ASK_LOGIN_SHELL}' </dev/null 2>/dev/null)`,
  `  prefix=$(${lineAfter(NPM_PREFIX_MARK)})`,
  `  node=$(${lineAfter(LOGIN_NODE_MARK)})`,
  '  npm_bin="${prefix%/}/bin"',
  `  if [ -x "$npm_bin/${DEFAULT_SWARMPOST_PATH}" ]; then`,
  `    found="$npm_bin/${DEFAULT_SWARMPOST_PATH}"`,
  '    case "$node" in /*) PATH="$(dirname "$node"):$PATH" ;; esac',
  '    PATH="$npm_bin:$PATH"',
  "  fi",
  "fi",
  'if [ -z "$found" ]; then',
  '  if [ "$(uname)" = Darwin ] && command -v brew >/dev/null 2>&1; then',
  `    echo '${SWARMPOST_MISSING_WITH_HOMEBREW_MARK}' >&2`,
  "  else",
  `    echo '${SWARMPOST_MISSING_MARK}' >&2`,
  "  fi",
  "  exit 127",
  "fi",
  'found_dir=$(dirname "$found")',
  'case "$configured" in',
  '  /*) PATH="$found_dir:$PATH" ;;',
  '  *) if [ -x "$found_dir/node" ]; then PATH="$found_dir:$PATH"; fi ;;',
  "esac",
  'set -- "$found" "$@"',
];

const PRINT_PATH_AND_NODE = [
  "printf '%s\\n' \"$1\"",
  'shebang=""',
  'IFS= read -r shebang < "$1" || :',
  'case "$shebang" in',
  "  '#!'*'/env '*node*) node=node ;;",
  "  '#!'*/node*) node=${shebang#??}; node=${node# }; node=${node%% *} ;;",
  '  *) node="" ;;',
  "esac",
  'if [ -z "$node" ]; then',
  `  echo ${NODE_NOT_USED}`,
  "else",
  `  "$node" --version 2>/dev/null || echo ${NODE_MISSING}`,
  "fi",
];

export const RUN_SCRIPT = [...USE_SWARMPOST, 'exec "$@"'].join("\n");

export const CHECK_SCRIPT = [...USE_SWARMPOST, ...PRINT_PATH_AND_NODE, 'exec "$@"'].join("\n");

export const RUN_WITH_SPEC_SCRIPT = [
  ...USE_SWARMPOST,
  "umask 077",
  'spec=$(mktemp "${TMPDIR:-/tmp}/ganger-spec.XXXXXX") || exit 1',
  `trap 'rm -f "$spec"' EXIT`,
  "trap 'exit 1' HUP INT TERM",
  'cat > "$spec" || exit 1',
  '"$@" --spec "$spec"',
].join("\n");

export const READ_DEFAULT_BRANCH_SCRIPT = [
  ...ADD_FIXED_DIRS,
  "export GIT_TERMINAL_PROMPT=0",
  "export GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10'",
  'for repo in "$@"; do',
  '  if head=$(git ls-remote --symref "$repo" HEAD); then',
  `    printf '%s\\n%s\\n' "$repo" "$head"`,
  "    exit 0",
  "  fi",
  "done",
  "exit 1",
].join("\n");

export function remoteScript(script: string, args: ReadonlyArray<string>): string {
  return toRemoteCommand(["sh", "-c", script, "sh", ...args]);
}

export function readMissingMark(stderr: string): { homebrew: boolean } | null {
  const lines = stderr.split(/\r?\n/u);
  if (lines.includes(SWARMPOST_MISSING_WITH_HOMEBREW_MARK)) return { homebrew: true };
  return lines.includes(SWARMPOST_MISSING_MARK) ? { homebrew: false } : null;
}
