export interface RouteRuleEntry {
  rule: unknown;
  enabled: boolean;
}

export interface RouteRuleSnapshot {
  version: 1;
  rules: RouteRuleEntry[];
}

const STORAGE_PREFIX = "sing-box-dashboard.route-rules.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storageKey(profileId: string): string {
  return `${STORAGE_PREFIX}${profileId}`;
}

function loadStoredSnapshot(profileId: string): unknown {
  try {
    const raw = localStorage.getItem(storageKey(profileId));
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function saveStoredSnapshot(profileId: string, snapshot: RouteRuleSnapshot): void {
  try {
    localStorage.setItem(storageKey(profileId), JSON.stringify(snapshot));
  } catch {
    // Storage may be unavailable; the rules remain editable for this session.
  }
}

export function routeRulesFromConfig(config: Record<string, unknown>): unknown[] {
  const route = config.route;
  if (!isRecord(route) || !Array.isArray(route.rules)) {
    return [];
  }
  return route.rules;
}

function isSnapshot(value: unknown): value is RouteRuleSnapshot {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.rules)) {
    return false;
  }
  return value.rules.every(
    (entry) =>
      isRecord(entry) && typeof entry.enabled === "boolean" && "rule" in entry,
  );
}

export function loadRouteRuleSnapshot(
  profileId: string,
  config: Record<string, unknown>,
): RouteRuleSnapshot {
  const currentRules = routeRulesFromConfig(config);
  const stored = loadStoredSnapshot(profileId);
  if (isSnapshot(stored)) {
    const effectiveRules = stored.rules
      .filter((entry) => entry.enabled)
      .map((entry) => entry.rule);
    if (JSON.stringify(effectiveRules) === JSON.stringify(currentRules)) {
      return stored;
    }
  }
  const snapshot: RouteRuleSnapshot = {
    version: 1,
    rules: currentRules.map((rule) => ({ rule, enabled: true })),
  };
  saveStoredSnapshot(profileId, snapshot);
  return snapshot;
}

export function saveRouteRuleSnapshot(
  profileId: string,
  snapshot: RouteRuleSnapshot,
): void {
  saveStoredSnapshot(profileId, snapshot);
}

export function applyRouteRuleSnapshot(
  config: Record<string, unknown>,
  snapshot: RouteRuleSnapshot,
): Record<string, unknown> {
  const route = isRecord(config.route) ? { ...config.route } : {};
  route.rules = snapshot.rules
    .filter((entry) => entry.enabled)
    .map((entry) => entry.rule);
  return { ...config, route };
}
