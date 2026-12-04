export interface SplitReport {
  done: string;
  left: string | null;
}

const LEFT_START = /(?<=[.!?다요]|\n)\s*(?=남은 일)/;

export function splitReport(report: string): SplitReport {
  const text = report.trim();
  const match = LEFT_START.exec(text);
  if (match === null) return { done: text, left: null };
  const done = text.slice(0, match.index).trim();
  const rest = text.slice(match.index).trim();
  const left = /^남은 일은\s*없/.test(rest) ? rest : rest.replace(/^남은 일(?:은|:)\s*/, "");
  if (done === "" || left === "") return { done: text, left: null };
  return { done, left };
}
