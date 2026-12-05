export type PushPermission = "granted" | "denied" | "undetermined";

export interface PushResponse {
  data: unknown;
}

export interface PresentedPush {
  identifier: string;
  data: unknown;
}

export type BadgeFailure = "badge-off" | "rejected" | "not-applied" | "error";

export interface BadgeSync {
  before: number | null;
  target: number;
  ok: boolean;
  after: number | null;
  at: string;
  failure: BadgeFailure | null;
}

export interface PushDevicePort {
  supported: boolean;
  permission(): Promise<PushPermission>;
  requestPermission(): Promise<PushPermission>;
  pushAddress(): Promise<string | null>;
  subscribeResponses(handler: (response: PushResponse) => void): () => void;
  presentedNotifications(): Promise<PresentedPush[]>;
  dismissNotifications(identifiers: ReadonlyArray<string>): Promise<void>;
  badgeCount(): Promise<number | null>;
  badgeAllowed(): Promise<boolean | null>;
  setBadgeCount(count: number): Promise<boolean>;
  lastBadgeSync(): Promise<BadgeSync | null>;
  rememberBadgeSync(sync: BadgeSync): Promise<void>;
}

export interface PushMemoryValue {
  asked: boolean;
  registered: boolean;
  address: string | null;
}

export const EMPTY_PUSH_MEMORY: PushMemoryValue = {
  asked: false,
  registered: false,
  address: null,
};

export interface PushMemory {
  load(): Promise<PushMemoryValue>;
  save(value: PushMemoryValue): Promise<void>;
  clear(): Promise<void>;
}
