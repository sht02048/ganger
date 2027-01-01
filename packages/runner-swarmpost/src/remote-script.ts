import { toRemoteCommand } from "@ganger/runner-orca";

export const SWARMPOST_MISSING_MARK = "@@ganger-swarmpost-missing";

const FIND_PROGRAM = [
  'case "$1" in /*) PATH="$(dirname "$1"):$PATH" ;; esac',
  'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"',
  "export PATH",
];

const REQUIRE_SWARMPOST = `command -v "$1" >/dev/null 2>&1 || { printf '%s\\n' '${SWARMPOST_MISSING_MARK}' >&2; exit 127; }`;

export const RUN_SCRIPT = [...FIND_PROGRAM, REQUIRE_SWARMPOST, 'exec "$@"'].join("\n");

export const RUN_WITH_SPEC_SCRIPT = [
  ...FIND_PROGRAM,
  REQUIRE_SWARMPOST,
  "umask 077",
  'spec=$(mktemp "${TMPDIR:-/tmp}/ganger-spec.XXXXXX") || exit 1',
  `trap 'rm -f "$spec"' EXIT`,
  "trap 'exit 1' HUP INT TERM",
  'cat > "$spec" || exit 1',
  '"$@" --spec "$spec"',
].join("\n");

export const READ_DEFAULT_BRANCH_SCRIPT = [
  ...FIND_PROGRAM.slice(1),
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
