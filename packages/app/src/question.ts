export const HUMAN_CHECK_NOTE_MAX = 10_000;

export function isHumanCheckNoteTooLong(note: string): boolean {
  return Array.from(note).length > HUMAN_CHECK_NOTE_MAX;
}

export interface QuestionChoice {
  marker: string | null;
  text: string;
  answer: string;
  recommended?: boolean;
  plus?: string | null;
  minus?: string | null;
}

export type QuestionRefName =
  | { kind: "pull-request"; number: string }
  | { kind: "issue"; number: string }
  | { kind: "ci-run" }
  | { kind: "commit"; sha: string }
  | { kind: "link"; text: string }
  | { kind: "text"; text: string };

export interface QuestionRef {
  text: string;
  href: string | null;
  name: QuestionRefName;
}

export interface QuestionStructure {
  headline: string;
  reasons: string[];
  refs: QuestionRef[];
  source: string;
}

export interface ReadQuestion {
  lead: string[];
  choices: QuestionChoice[];
  after: string[];
  structure?: QuestionStructure;
}

interface Item {
  label: string;
  text: string;
}

interface ListParse {
  lead: string;
  items: Item[];
  after: string;
}

const LINE_MARKER = /^\s*(?:\(([A-Za-z]|\d{1,2})\)|([A-Za-z]|\d{1,2})[.)])\s+(.*)$/;
const INLINE_MARKER = /(?<=^|\s)(?:\(([A-Za-z]|\d{1,2})\)|([A-Za-z]|\d{1,2})\))(?=\s)/g;
const SENTENCE_END = /(?<=[.!?。？！])\s+/;
const ASKS = /[?？]/;
const ENDS_ASKING = /[?？]\s*$/;
const ENDS_INTRODUCING = /[:：]\s*$/;

const LABEL_LINE = /^[ \t]*([A-Za-z]+):[ \t]*(.*)$/;
const BULLET = /^[ \t]*[-*•][ \t]+/;
const RECOMMENDED_SUFFIX = /\s*\(추천\)$/;
const LINK = /^https?:\/\//;

const QUESTION_LABELS = ["Why", "Effects", "Refs"] as const;
const HUMAN_CHECK_LABELS = ["Status", "Check", "Effect", "Undo", "Risk", "Refs"] as const;

interface Sections<Label extends string> {
  before: string;
  sections: Map<Label, string[]>;
  trailing: string;
}

export interface HumanCheckItem {
  text: string;
  note: string | null;
}

export type HumanCheckStatusKind = "commit" | "result";

export interface HumanCheckStructure {
  headline: string;
  rest: string[];
  status: string[];
  checks: string[];
  checkItems: HumanCheckItem[];
  effect: string[];
  undo: string[];
  risk: string[];
  refs: QuestionRef[];
}

export function readQuestion(body: string, options: ReadonlyArray<string>): ReadQuestion {
  const labelled = labelledSections(body, QUESTION_LABELS);
  if (labelled !== null) return structuredQuestion(body, options, labelled);
  if (options.length > 0) {
    return {
      lead: paragraphsOf(body),
      choices: options.map((option) => ({ marker: null, text: option, answer: option })),
      after: [],
    };
  }
  const list = listOnLines(body) ?? listInline(body);
  if (list === null) return { lead: paragraphsOf(body), choices: [], after: [] };
  return {
    lead: paragraphsOf(list.lead),
    choices: list.items.map(({ label, text }) => ({
      marker: label,
      text,
      answer: `(${label}) ${text}`,
    })),
    after: paragraphsOf(list.after),
  };
}

export function questionSummary(body: string, options: ReadonlyArray<string>): string {
  const { lead, choices, structure } = readQuestion(body, options);
  if (structure !== undefined && structure.headline !== "") return structure.headline;
  if (choices.length === 0 || lead.length === 0) return body;
  return lead.join("\n");
}

export function readHumanCheck(body: string): HumanCheckStructure | null {
  const labelled = labelledSections(body, HUMAN_CHECK_LABELS);
  if (labelled === null) return null;
  const { before, sections, trailing } = labelled;
  const [headline = "", ...afterHeadline] = before.trim().split("\n");
  const checks = listOf(sections.get("Check") ?? []);
  return {
    headline: headline.trim(),
    rest: [...paragraphsOf(afterHeadline.join("\n")), ...paragraphsOf(trailing)],
    status: listOf(sections.get("Status") ?? []),
    checks,
    checkItems: checks.map(checkItemOf),
    effect: itemsOf(sections.get("Effect") ?? []),
    undo: itemsOf(sections.get("Undo") ?? []),
    risk: itemsOf(sections.get("Risk") ?? []),
    refs: refsOf(sections.get("Refs") ?? []),
  };
}

const STATUS_COMMIT = /^head[ \t]+[0-9a-f]{7,40}$/i;
const OPENING = new Set(["(", "（", "["]);
const CLOSING = new Set([")", "）", "]"]);
const SEPARATORS = new Set([",", "，"]);

export function humanCheckStatusKind(item: string): HumanCheckStatusKind {
  return STATUS_COMMIT.test(item.trim()) ? "commit" : "result";
}

export function humanCheckRiskOf(structure: HumanCheckStructure): string[] {
  if (structure.risk.length > 0) return structure.risk;
  return [...structure.effect, ...structure.undo];
}

function listOf(lines: ReadonlyArray<string>): string[] {
  if (lines.some((line) => BULLET.test(line))) return itemsOf(lines);
  return lines
    .flatMap(splitOutsideBrackets)
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

function splitOutsideBrackets(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const chars = Array.from(line);
  let offset = 0;
  for (const char of chars) {
    if (OPENING.has(char)) depth += 1;
    else if (CLOSING.has(char) && depth > 0) depth -= 1;
    else if (SEPARATORS.has(char) && depth === 0) {
      parts.push(line.slice(start, offset));
      start = offset + char.length;
    }
    offset += char.length;
  }
  parts.push(line.slice(start));
  if (depth > 0) return line.split(/[,，]/);
  return parts;
}

function checkItemOf(item: string): HumanCheckItem {
  const text = item.trim();
  const close = text.at(-1);
  if (close !== ")" && close !== "）") return { text, note: null };
  let depth = 0;
  for (let index = text.length - 1; index >= 0; index -= 1) {
    const char = text.charAt(index);
    if (CLOSING.has(char)) depth += 1;
    else if (OPENING.has(char)) depth -= 1;
    if (depth !== 0) continue;
    const before = text.slice(0, index).trim();
    const note = text.slice(index + 1, -1).trim();
    if (before === "" || note === "") return { text, note: null };
    return { text: before, note };
  }
  return { text, note: null };
}

function labelledSections<Label extends string>(
  body: string,
  labels: ReadonlyArray<Label>,
): Sections<Label> | null {
  const isLabel = (word: string | undefined): word is Label =>
    labels.some((label) => label === word);
  const lines = body.split("\n");
  const before: string[] = [];
  const sections = new Map<Label, string[]>();
  const trailing: string[] = [];
  let current: string[] | null = null;
  let afterBlank = false;
  for (const line of lines) {
    const match = LABEL_LINE.exec(line);
    const label = match?.[1];
    if (isLabel(label)) {
      current = sections.get(label) ?? [];
      sections.set(label, current);
      afterBlank = false;
      const rest = (match?.[2] ?? "").trim();
      if (rest !== "") current.push(rest);
      continue;
    }
    if (current === null) {
      (sections.size === 0 ? before : trailing).push(line);
      continue;
    }
    if (line.trim() === "") {
      afterBlank = true;
      continue;
    }
    if (afterBlank && !BULLET.test(line)) {
      current = null;
      trailing.push(line);
      continue;
    }
    afterBlank = false;
    current.push(line);
  }
  if (sections.size === 0) return null;
  return { before: before.join("\n"), sections, trailing: trailing.join("\n") };
}

function structuredQuestion(
  body: string,
  options: ReadonlyArray<string>,
  { before, sections, trailing }: Sections<(typeof QUESTION_LABELS)[number]>,
): ReadQuestion {
  const lead = paragraphsOf(before);
  const effects = itemsOf(sections.get("Effects") ?? []);
  return {
    lead,
    choices: options.map((option) => {
      const recommended = RECOMMENDED_SUFFIX.test(option);
      const text = recommended ? option.replace(RECOMMENDED_SUFFIX, "").trim() : option;
      const effect = effectOf(effects, [option, text]);
      return {
        marker: null,
        text,
        answer: option,
        recommended,
        plus: effect?.plus ?? null,
        minus: effect?.minus ?? null,
      };
    }),
    after: paragraphsOf(trailing),
    structure: {
      headline: lead[0] ?? "",
      reasons: itemsOf(sections.get("Why") ?? []),
      refs: refsOf(sections.get("Refs") ?? []),
      source: body,
    },
  };
}

function itemsOf(lines: ReadonlyArray<string>): string[] {
  const items: string[] = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    if (BULLET.test(line) || items.length === 0) {
      items.push(line.replace(BULLET, "").trim());
      continue;
    }
    items[items.length - 1] = `${items.at(-1) ?? ""} ${line.trim()}`;
  }
  return items.filter((item) => item !== "");
}

function effectOf(
  effects: ReadonlyArray<string>,
  names: ReadonlyArray<string>,
): { plus: string | null; minus: string | null } | null {
  const longestFirst = [...names].sort((a, b) => b.length - a.length);
  for (const written of effects) {
    const effect = written.replace(/\s*\(추천\)(?=\s*[:：])/, "");
    const name = longestFirst.find((candidate) => labelColon(effect, candidate) !== null);
    if (name === undefined) continue;
    return splitEffect(effect.slice(labelColon(effect, name) ?? 0).trim());
  }
  return null;
}

function labelColon(effect: string, name: string): number | null {
  if (!effect.startsWith(name)) return null;
  const colon = /^\s*[:：]/.exec(effect.slice(name.length));
  return colon === null ? null : name.length + colon[0].length;
}

function splitEffect(text: string): { plus: string | null; minus: string | null } {
  const spaced = /\s\/\s/.exec(text);
  if (spaced === null) return { plus: emptyToNull(text), minus: null };
  return {
    plus: emptyToNull(text.slice(0, spaced.index).trim()),
    minus: emptyToNull(text.slice(spaced.index + spaced[0].length).trim()),
  };
}

function emptyToNull(text: string): string | null {
  return text === "" ? null : text;
}

function refsOf(lines: ReadonlyArray<string>): QuestionRef[] {
  return lines
    .flatMap((line) => line.replace(BULLET, "").split(/,\s+/))
    .flatMap((ref) => (LINK.test(ref.trim()) ? [ref] : ref.split(",")))
    .map((ref) => ref.trim())
    .filter((ref) => ref !== "")
    .map((ref) =>
      LINK.test(ref)
        ? { text: ref, href: ref, name: linkName(ref) }
        : { text: ref, href: null, name: { kind: "text", text: ref } },
    );
}

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);
const GITHUB_PULL = /^\/[^/]+\/[^/]+\/pull\/(\d+)(?:\/|$)/;
const GITHUB_ISSUE = /^\/[^/]+\/[^/]+\/issues\/(\d+)(?:\/|$)/;
const GITHUB_RUN = /^\/[^/]+\/[^/]+\/actions\/runs\/\d+(?:\/|$)/;
const GITHUB_COMMIT = /^\/[^/]+\/[^/]+\/commit\/([0-9a-f]{7,40})(?:\/|$)/i;
const SHORT_SHA = 7;

function parsedUrl(href: string): URL | null {
  try {
    return new URL(href);
  } catch {
    return null;
  }
}

export function linkName(href: string): QuestionRefName {
  const url = parsedUrl(href);
  if (url === null) return { kind: "link", text: href };
  if (GITHUB_HOSTS.has(url.hostname)) {
    const path = url.pathname;
    const pull = GITHUB_PULL.exec(path)?.[1];
    if (pull !== undefined) return { kind: "pull-request", number: pull };
    const issue = GITHUB_ISSUE.exec(path)?.[1];
    if (issue !== undefined) return { kind: "issue", number: issue };
    if (GITHUB_RUN.test(path)) return { kind: "ci-run" };
    const sha = GITHUB_COMMIT.exec(path)?.[1];
    if (sha !== undefined) return { kind: "commit", sha: sha.slice(0, SHORT_SHA) };
  }
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  const last = segments.at(-1);
  if (last === undefined) return { kind: "link", text: url.host };
  if (segments.length === 1) return { kind: "link", text: `${url.host}/${last}` };
  return { kind: "link", text: `${url.host}/…/${last}` };
}

export function shortRefName(ref: { text: string; href: string | null }): QuestionRefName {
  if (ref.href !== null) return linkName(ref.href);
  const tail = ref.text
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment !== "")
    .at(-1);
  return { kind: "text", text: tail ?? ref.text };
}

export function sentAnswerOf(
  answer: string,
  choices: ReadonlyArray<QuestionChoice>,
): { answer: string; note: string | null } {
  for (const choice of choices) {
    if (answer === choice.answer) return { answer: choice.text, note: null };
    const prefix = `${choice.answer}\n\n`;
    if (answer.startsWith(prefix))
      return { answer: choice.text, note: answer.slice(prefix.length).trim() || null };
  }
  return { answer, note: null };
}

export function paragraphsOf(text: string): string[] {
  return text
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

function listOnLines(body: string): ListParse | null {
  const lines = body.split("\n");
  for (let start = 0; start < lines.length; start += 1) {
    const first = lineItem(lines[start] ?? "");
    if (first === null || !startsSequence(first.label)) continue;
    const items: Item[] = [first];
    let end = start + 1;
    while (end < lines.length) {
      const line = lines[end] ?? "";
      const last = items.at(-1);
      if (last === undefined) break;
      const next = lineItem(line);
      if (next !== null && next.label === following(last.label)) {
        items.push(next);
        end += 1;
        continue;
      }
      if (line.trim() === "") {
        const ahead = lines.slice(end).findIndex((rest) => rest.trim() !== "");
        const nextItem = ahead === -1 ? null : lineItem(lines[end + ahead] ?? "");
        if (nextItem !== null && nextItem.label === following(last.label)) {
          end += ahead;
          continue;
        }
        break;
      }
      if (/^\s/.test(line)) {
        last.text = `${last.text} ${line.trim()}`;
        end += 1;
        continue;
      }
      break;
    }
    if (items.length < 2) continue;
    const lead = lines.slice(0, start).join("\n");
    const after = lines.slice(end).join("\n");
    if (!asksRightBefore(lead)) continue;
    return { lead, items, after };
  }
  return null;
}

function listInline(body: string): ListParse | null {
  const markers = [...body.matchAll(INLINE_MARKER)].map((match) => {
    const after = match.index + match[0].length;
    const space = /^\s*/.exec(body.slice(after))?.[0].length ?? 0;
    return { label: match[1] ?? match[2] ?? "", start: match.index, end: after + space };
  });
  for (let first = 0; first < markers.length; first += 1) {
    const head = markers[first];
    if (head === undefined || !startsSequence(head.label)) continue;
    const chain = [head];
    for (const marker of markers.slice(first + 1)) {
      const last = chain.at(-1);
      if (last !== undefined && marker.label === following(last.label)) chain.push(marker);
    }
    if (chain.length < 2) continue;
    const items = chain.map((marker, index) => ({
      label: marker.label,
      text: body.slice(marker.end, chain[index + 1]?.start ?? body.length),
    }));
    const lastItem = items.at(-1);
    if (lastItem === undefined) continue;
    const [lastText, tail] = splitTail(
      lastItem.text,
      items.map((item) => item.label),
    );
    lastItem.text = lastText;
    const lead = body.slice(0, head.start);
    if (!asksRightBefore(lead)) continue;
    return {
      lead,
      items: items.map((item) => ({ label: item.label, text: item.text.trim() })),
      after: tail,
    };
  }
  return null;
}

function asksRightBefore(lead: string): boolean {
  return ENDS_ASKING.test(lead) || (ENDS_INTRODUCING.test(lead) && ASKS.test(lead));
}

function splitTail(text: string, labels: ReadonlyArray<string>): [string, string] {
  const [own = "", ...rest] = text.split(/\n[ \t]*\n/);
  const restText = rest.join("\n\n");
  const sentences = own.trim().split(SENTENCE_END);
  const mention = sentences.findIndex(
    (sentence, index) => index > 0 && labels.some((label) => mentions(sentence, label)),
  );
  if (mention === -1) return [own, restText];
  return [
    sentences.slice(0, mention).join(" "),
    [sentences.slice(mention).join(" "), restText].filter((part) => part !== "").join("\n\n"),
  ];
}

function mentions(sentence: string, label: string): boolean {
  return new RegExp(`(?:^|[^A-Za-z0-9])${label}(?:$|[^A-Za-z0-9])`).test(sentence);
}

function lineItem(line: string): Item | null {
  const match = LINE_MARKER.exec(line);
  if (match === null) return null;
  const text = (match[3] ?? "").trim();
  if (text === "") return null;
  return { label: match[1] ?? match[2] ?? "", text };
}

function startsSequence(label: string): boolean {
  return label === "A" || label === "a" || label === "1";
}

function following(label: string): string {
  if (/^\d+$/.test(label)) return String(Number(label) + 1);
  return String.fromCharCode(label.charCodeAt(0) + 1);
}
