import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { RemoteExec, RemoteResult, RemoteRunOptions } from "@ganger/runner-orca";
import { LOGIN_SHELL_LIMIT } from "./remote-script.js";

interface Reply {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}

const DIVIDER = "\u001f";
const CALL_END = "\u001e";

export class FakeMachine implements RemoteExec {
  readonly dir = mkdtempSync(join(tmpdir(), "ganger-swarmpost-"));
  readonly commands: string[] = [];
  lost: Partial<RemoteResult> | null = null;
  loginShellLimit = LOGIN_SHELL_LIMIT;
  readonly bin = join(this.dir, "bin");
  readonly homebrewBin = join(this.dir, "homebrew", "bin");
  private readonly loginShell = join(this.dir, "login-shell");
  private readonly loginShellCalls = join(this.dir, "login-shell.calls");

  constructor() {
    mkdirSync(this.bin);
    mkdirSync(join(this.dir, "tmp"));
    this.onLogin({ path: [] });
    this.system("Linux");
  }

  system(name: "Darwin" | "Linux"): this {
    return this.write(join(this.bin, "uname"), ["#!/bin/sh", `echo ${name}`]);
  }

  onLogin({
    path,
    greeting = "",
    profile = ":",
  }: {
    path: string[];
    greeting?: string;
    profile?: string;
  }): this {
    return this.write(this.loginShell, [
      "#!/bin/sh",
      `echo called >> '${this.loginShellCalls}'`,
      '[ "$1" = -lc ] || exit 98',
      `printf '%s' '${greeting}'`,
      profile,
      `PATH='${[...path, "/usr/bin", "/bin"].join(":")}' exec /bin/sh -c "$2"`,
    ]);
  }

  get loginShellCount(): number {
    if (!existsSync(this.loginShellCalls)) return 0;
    return readFileSync(this.loginShellCalls, "utf8").trim().split("\n").length;
  }

  installNpm(bin: string, prefix: string): this {
    return this.write(join(bin, "npm"), [
      "#!/bin/sh",
      `[ "$*" = "prefix -g" ] && echo '${prefix}'`,
    ]);
  }

  installNode(bin: string, version: string): this {
    return this.write(join(bin, "node"), [
      "#!/bin/sh",
      `[ "$1" = --version ] && { echo '${version}'; exit 0; }`,
      `echo '${version}' >> '${join(this.dir, "node.runs")}'`,
      'exec /bin/sh "$@"',
    ]);
  }

  get nodeRuns(): string[] {
    const log = join(this.dir, "node.runs");
    return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  }

  install(
    program: string,
    replies: Record<string, Reply>,
    { bin = this.bin, shebang = "#!/bin/sh" }: { bin?: string; shebang?: string } = {},
  ): this {
    const cases = Object.entries(replies).map(([pattern, reply], index) => {
      const out = join(this.dir, `${program}-${index}.out`);
      const err = join(this.dir, `${program}-${index}.err`);
      writeFileSync(out, reply.stdout ?? "");
      writeFileSync(err, reply.stderr ?? "");
      return `${pattern}) cat '${out}'; cat '${err}' >&2; exit ${reply.exitCode ?? 0} ;;`;
    });
    const script = [
      shebang,
      `for word in "$@"; do printf '%s${DIVIDER}' "$word"; done >> '${this.log(program)}'`,
      `printf '${CALL_END}' >> '${this.log(program)}'`,
      'previous=""',
      'for word in "$@"; do',
      `  if [ "$previous" = --spec ]; then cp "$word" '${this.specCopy}'; fi`,
      '  previous="$word"',
      "done",
      'case "$*" in',
      ...cases,
      "*) echo unexpected >&2; exit 99 ;;",
      "esac",
    ];
    return this.write(join(bin, program), script);
  }

  calls(program: string): string[][] {
    if (!existsSync(this.log(program))) return [];
    return readFileSync(this.log(program), "utf8")
      .split(CALL_END)
      .slice(0, -1)
      .map((call) => call.split(DIVIDER).slice(0, -1));
  }

  get spec(): string {
    return readFileSync(this.specCopy, "utf8");
  }

  get temporaryDir(): string {
    return join(this.dir, "tmp");
  }

  run(command: string, options: RemoteRunOptions): Promise<RemoteResult> {
    this.commands.push(command);
    if (this.lost !== null) {
      return Promise.resolve({
        exitCode: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        ...this.lost,
      });
    }
    return new Promise((resolve, reject) => {
      const onThisMachine = command
        .replaceAll(LOGIN_SHELL_LIMIT, this.loginShellLimit)
        .replaceAll("/opt/homebrew/bin", this.homebrewBin)
        .replaceAll("/usr/local/bin", join(this.dir, "usr-local", "bin"));
      const child = spawn("/bin/sh", ["-c", onThisMachine], {
        env: {
          PATH: `${this.bin}:/usr/bin:/bin`,
          HOME: this.dir,
          TMPDIR: this.temporaryDir,
          SHELL: this.loginShell,
        },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
      child.stdin.on("error", () => undefined);
      child.on("error", reject);
      child.on("close", (exitCode) => resolve({ exitCode, stdout, stderr, timedOut: false }));
      child.stdin.end(options.stdin ?? "");
    });
  }

  remove(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }

  private write(path: string, lines: string[]): this {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, lines.join("\n"));
    chmodSync(path, 0o755);
    return this;
  }

  private get specCopy(): string {
    return join(this.dir, "spec-copy");
  }

  private log(program: string): string {
    return join(this.dir, `${program}.calls`);
  }
}
