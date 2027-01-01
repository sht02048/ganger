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
import { join } from "node:path";
import type { RemoteExec, RemoteResult, RemoteRunOptions } from "@ganger/runner-orca";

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
  private readonly bin = join(this.dir, "bin");

  constructor() {
    mkdirSync(this.bin);
    mkdirSync(join(this.dir, "tmp"));
  }

  install(program: string, replies: Record<string, Reply>): this {
    const cases = Object.entries(replies).map(([pattern, reply], index) => {
      const out = join(this.dir, `${program}-${index}.out`);
      const err = join(this.dir, `${program}-${index}.err`);
      writeFileSync(out, reply.stdout ?? "");
      writeFileSync(err, reply.stderr ?? "");
      return `${pattern}) cat '${out}'; cat '${err}' >&2; exit ${reply.exitCode ?? 0} ;;`;
    });
    const script = [
      "#!/bin/sh",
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
    ].join("\n");
    const path = join(this.bin, program);
    writeFileSync(path, script);
    chmodSync(path, 0o755);
    return this;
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
      const child = spawn("/bin/sh", ["-c", command], {
        env: { PATH: `${this.bin}:/usr/bin:/bin`, HOME: this.dir, TMPDIR: this.temporaryDir },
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

  private get specCopy(): string {
    return join(this.dir, "spec-copy");
  }

  private log(program: string): string {
    return join(this.dir, `${program}.calls`);
  }
}
