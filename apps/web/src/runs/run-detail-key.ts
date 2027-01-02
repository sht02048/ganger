export function runDetailKey(runId: string) {
  return ["runs", "detail", runId] as const;
}
