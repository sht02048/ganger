function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const HOST_ROOT = 3;

function currentRootOf(fiber: unknown): unknown {
  let node = fiber;
  while (isRecord(node)) {
    if (node["tag"] === HOST_ROOT) {
      const root = node["stateNode"];
      return isRecord(root) ? root["current"] : undefined;
    }
    node = node["return"];
  }
  return undefined;
}

function pathTo(root: unknown, element: Element): ReadonlyArray<Record<string, unknown>> {
  const pending: Array<{ fiber: unknown; path: ReadonlyArray<Record<string, unknown>> }> = [
    { fiber: root, path: [] },
  ];
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined || !isRecord(next.fiber)) continue;
    const path = [...next.path, next.fiber];
    if (next.fiber["stateNode"] === element) return path;
    pending.push({ fiber: next.fiber["sibling"], path: next.path });
    pending.push({ fiber: next.fiber["child"], path });
  }
  return [];
}

export function nativePropOf(element: Element, name: string): unknown {
  const fiberKey = Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
  const created: unknown = fiberKey === undefined ? undefined : Reflect.get(element, fiberKey);
  const path = pathTo(currentRootOf(created), element);
  for (const fiber of [...path].reverse()) {
    const props = fiber["memoizedProps"];
    if (isRecord(props) && name in props) return props[name];
  }
  return undefined;
}
