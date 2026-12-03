import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

const spacedParticle =
  /[A-Za-z0-9})\]/] (으로|을|를|이|가|은|는|로|와|과|에|의|도)(?=$|[\s\p{P}])/u;

interface SpacedParticle {
  file: string;
  key: string;
  value: string;
}

function spacedParticlesIn(file: string, json: unknown, key = ""): SpacedParticle[] {
  if (typeof json === "string") {
    return spacedParticle.test(json) ? [{ file, key, value: json }] : [];
  }
  if (typeof json === "object" && json !== null) {
    return Object.entries(json).flatMap(([name, value]) =>
      spacedParticlesIn(file, value, key === "" ? name : `${key}.${name}`),
    );
  }
  return [];
}

const jsonFilesIn = (dir: string): string[] =>
  readdirSync(join(root, dir))
    .filter((name) => name.endsWith(".json"))
    .map((name) => `${dir}/${name}`);

const koreanMessageFiles = [
  ...jsonFilesIn("apps/web/messages/ko"),
  "apps/mobile/messages/ko.json",
  ...jsonFilesIn("apps/desktop/messages/ko"),
];

describe("한국어 메시지의 조사 띄어쓰기", () => {
  it("웹·모바일·데스크톱 한국어 메시지 파일을 모두 읽는다", () => {
    expect(koreanMessageFiles).toContain("apps/web/messages/ko/settings.json");
    expect(koreanMessageFiles).toContain("apps/web/messages/ko/ds.json");
    expect(koreanMessageFiles).toContain("apps/mobile/messages/ko.json");
    expect(koreanMessageFiles).toContain("apps/desktop/messages/ko/screens.json");
  });

  it("영문·숫자·변수·괄호·경로 바로 뒤의 조사를 띄어 쓰지 않는다", () => {
    const found = koreanMessageFiles.flatMap((file) =>
      spacedParticlesIn(file, JSON.parse(readFileSync(join(root, file), "utf8"))),
    );
    expect(found).toEqual([]);
  });

  it.each([
    "런이 이 시간을 넘기면 멈추고 Failed 로 끝내요.",
    "지금 키 ••••{last4} 를 바꿔요",
    "Linear 워크스페이스 {workspace} 의 {user} 계정으로 확인했어요",
    "Linear 워크스페이스 {workspace} 로 확인했어요",
    "이 서버 기계에서 gh auth login 을 하거나 토큰을 붙여 넣어 주세요",
    "~/.ssh/config 의 Host 이름이에요",
    "/api/webhooks/ 경로만 /api/webhooks/ 로 넘겨요",
    "서버를 3000 이 아닌 포트로 띄웠다면",
    "괄호(예시) 는 빼요",
    "shortcut 으로 키를 보여요",
    "끝에 붙은 PR 도",
  ])("띄어 쓴 조사를 찾는다: %s", (value) => {
    expect(spacedParticlesIn("fixture.json", { key: value })).toEqual([
      { file: "fixture.json", key: "key", value },
    ]);
  });

  it.each([
    "런이 이 시간을 넘기면 멈추고 Failed로 끝내요.",
    "Linear 워크스페이스 {workspace}의 {user} 계정으로 확인했어요",
    "PR 이름",
    "{count}개 이상",
    "{count} 이상",
    "http://127.0.0.1 에서 바꿔 주세요",
    "https://hooks.example.com 처럼 넣어 주세요",
    "Gemini · 이 러너에 없어요",
    "휴대폰에서 이 Mac 열기",
  ])("붙여 쓴 조사와 조사가 아닌 낱말은 통과한다: %s", (value) => {
    expect(spacedParticlesIn("fixture.json", { key: value })).toEqual([]);
  });

  it("중첩한 키를 점으로 이어 보인다", () => {
    expect(spacedParticlesIn("fixture.json", { a: { b: ["Failed 로"] } })).toEqual([
      { file: "fixture.json", key: "a.b.0", value: "Failed 로" },
    ]);
  });
});
