import { useEffect, useState } from "react";

import { describeError } from "../api/stream";
import type { DesktopHost, DesktopProfile } from "../app/desktop";
import { showError } from "../app/errorStore";
import { useI18n, type MessageKey, type Translate } from "../app/i18n";
import {
  applyRouteRuleSnapshot,
  loadRouteRuleSnapshot,
  saveRouteRuleSnapshot,
  type RouteRuleSnapshot,
} from "../app/routeRules";
import { Icon, type IconName } from "../components/Icon";
import { Badge, Button, Dialog, Spinner, Switch } from "../components/ui";
import type { BadgeTone } from "../components/ui";
import { cx } from "../lib/cx";
import styles from "./ProfileViews.module.css";

interface RuleCondition {
  label: string;
  value: string;
  kind: "domain" | "ip" | "other";
  icon: IconName;
}

interface RuleDescription {
  action: string;
  actionTone: BadgeTone;
  actionIcon: IconName;
  actionTitle: string;
  logical: string | null;
  inverted: boolean;
  conditions: RuleCondition[];
}

const ACTION_STYLES: Record<
  string,
  { label: MessageKey; tone: BadgeTone; icon: IconName }
> = {
  route: { label: "Route", tone: "accent", icon: "route" },
  reject: { label: "Block", tone: "danger", icon: "close" },
  "hijack-dns": { label: "Hijack DNS", tone: "info", icon: "dns" },
  sniff: { label: "Sniff", tone: "info", icon: "search" },
  resolve: { label: "Resolve", tone: "info", icon: "dns" },
  bypass: { label: "Bypass", tone: "medium", icon: "swap_horiz" },
  predefined: { label: "Predefined action", tone: "medium", icon: "settings" },
};

const PLAIN_CONDITION_FIELDS = new Set([
  "domain",
  "domain_suffix",
  "domain_keyword",
  "domain_regex",
  "ip_cidr",
]);

const CONDITION_FIELDS: [string, MessageKey, IconName][] = [
  ["domain", "Domains", "language"],
  ["domain_suffix", "Domain suffixes", "language"],
  ["domain_keyword", "Domain keywords", "language"],
  ["domain_regex", "Domain regex", "language"],
  ["ip_cidr", "IP addresses", "hub"],
  ["port", "Ports", "cable"],
  ["port_range", "Port ranges", "cable"],
  ["protocol", "Protocol", "swap_horiz"],
  ["rule_set", "Rule sets", "folder"],
  ["geoip", "GeoIP", "hub"],
  ["geosite", "GeoSite", "language"],
  ["process_name", "Process name", "terminal"],
  ["package_name", "Package name", "terminal"],
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listValue(value: unknown): string | null {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const items = value
    .filter(
      (item): item is string | number =>
        typeof item === "string" || typeof item === "number",
    )
    .map(String);
  return items.length === 0 ? null : items.join(", ");
}

function conditionKind(field: string): RuleCondition["kind"] {
  if (field === "ip_cidr") {
    return "ip";
  }
  return PLAIN_CONDITION_FIELDS.has(field) ? "domain" : "other";
}

function appendConditions(
  rule: Record<string, unknown>,
  prefix: string,
  conditions: RuleCondition[],
  t: Translate,
): void {
  for (const [field, label, icon] of CONDITION_FIELDS) {
    const value = listValue(rule[field]);
    if (value !== null) {
      const kind = conditionKind(field);
      conditions.push({
        label:
          kind !== "other"
            ? prefix === ""
              ? ""
              : prefix.trim()
            : prefix === ""
              ? t(label)
              : `${prefix} ${t(label)}`,
        value,
        kind,
        icon,
      });
    }
  }
  if (rule.type === "logical" && Array.isArray(rule.rules)) {
    rule.rules.forEach((nested, index) => {
      if (isRecord(nested)) {
        appendConditions(nested, `${prefix}${index + 1}.`, conditions, t);
      }
    });
  }
}

function describeRule(rule: unknown, t: Translate): RuleDescription {
  if (!isRecord(rule)) {
    return {
      action: t("Rule"),
      actionTone: "neutral",
      actionIcon: "route",
      actionTitle: t("Rule"),
      logical: null,
      inverted: false,
      conditions: [],
    };
  }
  const actionName = typeof rule.action === "string" ? rule.action : null;
  const actionStyle = actionName === null ? undefined : ACTION_STYLES[actionName];
  const outbound = typeof rule.outbound === "string" ? rule.outbound : null;
  const logicalRule = rule.type === "logical";
  let action = actionStyle ? t(actionStyle.label) : actionName ?? t("Rule");
  let actionTone: BadgeTone = actionStyle?.tone ?? "neutral";
  let actionIcon: IconName = actionStyle?.icon ?? "route";
  let actionTitle = action;
  if (actionName === null && outbound !== null) {
    action = `→ ${outbound}`;
    actionTone = "accent";
    actionIcon = "route";
    actionTitle = `${t("Route")} → ${outbound}`;
  } else if (actionName === "route") {
    action = outbound === null ? t("Route") : `→ ${outbound}`;
    actionTitle = outbound === null ? t("Route") : `${t("Route")} → ${outbound}`;
  } else if (logicalRule && actionName === null) {
    action = t("Logical rule");
    actionTone = "info";
    actionIcon = "filter_list";
    actionTitle = action;
  }
  const conditions: RuleCondition[] = [];
  appendConditions(rule, "", conditions, t);
  if (conditions.length === 0) {
    conditions.push({
      label: "",
      value: t("All connections"),
      kind: "other",
      icon: "route",
    });
  }
  return {
    action,
    actionTone,
    actionIcon,
    actionTitle,
    logical: logicalRule
      ? rule.mode === "or"
        ? t("Any condition")
        : t("All conditions")
      : null,
    inverted: rule.invert === true,
    conditions,
  };
}

export function RouteRulesDialog(props: {
  host: DesktopHost;
  profile: DesktopProfile;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RouteRuleSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError(null);
    props.host.profiles
      .readContent(props.profile.id)
      .then((raw) => {
        if (stale) {
          return;
        }
        const parsed = JSON.parse(raw) as unknown;
        if (!isRecord(parsed)) {
          throw new Error(t("The profile content is not valid JSON"));
        }
        setContent(raw);
        setConfig(parsed);
        setSnapshot(loadRouteRuleSnapshot(props.profile.id, parsed));
      })
      .catch((loadError: unknown) => {
        if (!stale) {
          setError(describeError(loadError).message);
        }
      })
      .finally(() => {
        if (!stale) {
          setLoading(false);
        }
      });
    return () => {
      stale = true;
    };
  }, [props.host, props.profile.id, t]);

  const toggle = (index: number) => {
    if (snapshot === null || config === null || busyIndex !== null) {
      return;
    }
    const nextSnapshot: RouteRuleSnapshot = {
      ...snapshot,
      rules: snapshot.rules.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, enabled: !entry.enabled } : entry,
      ),
    };
    const nextConfig = applyRouteRuleSnapshot(config, nextSnapshot);
    const serialized = `${JSON.stringify(nextConfig, null, 2)}\n`;
    setBusyIndex(index);
    setNotice(null);
    void (async () => {
      try {
        const current = await props.host.profiles.readContent(props.profile.id);
        if (content !== null && current !== content) {
          throw new Error(t("The profile has changed. Reopen the rules."));
        }
        await props.host.profiles.writeContent(props.profile.id, serialized);
        saveRouteRuleSnapshot(props.profile.id, nextSnapshot);
        setContent(serialized);
        setConfig(nextConfig);
        setSnapshot(nextSnapshot);
        setError(null);
        try {
          await props.host.profiles.reload(props.profile.id);
        } catch {
          setNotice(t("Saved. Reload the service to apply the new rules."));
        }
      } catch (saveError) {
        showError(saveError);
      } finally {
        setBusyIndex(null);
      }
    })();
  };

  const enabledCount = snapshot?.rules.filter((entry) => entry.enabled).length ?? 0;

  return (
    <Dialog className={styles.rulesDialog} onClose={props.onClose}>
      <h3>{t("Route Rules")}</h3>
      <p className={styles.rulesSubtitle}>
        {props.profile.name} · {enabledCount} / {snapshot?.rules.length ?? 0}
      </p>
      {props.profile.type === "remote" && (
        <p className={styles.rulesNote}>
          {t("Remote profiles may reset disabled rules after an update.")}
        </p>
      )}
      {notice !== null && <p className={styles.rulesNote}>{notice}</p>}
      {loading ? (
        <Spinner />
      ) : error !== null ? (
        <p className="dialog-message">{error}</p>
      ) : snapshot !== null && snapshot.rules.length === 0 ? (
        <p className={styles.rulesEmpty}>{t("No route rules in this profile")}</p>
      ) : (
        <div className={styles.rulesList}>
          {snapshot?.rules.map((entry, index) => {
            const description = describeRule(entry.rule, t);
            const plainConditions = description.conditions.filter(
              (condition) => condition.kind !== "other",
            );
            const otherConditions = description.conditions.filter(
              (condition) => condition.kind === "other",
            );
            return (
              <div
                className={cx(styles.ruleRow, !entry.enabled && styles.ruleRowDisabled)}
                key={index}
              >
                <span className={styles.ruleIndex}>{index + 1}</span>
                <div className={styles.ruleMain}>
                  {plainConditions.length > 0 && (
                    <div className={styles.ruleValues}>
                      {plainConditions.map((condition, conditionIndex) => (
                        <span className={styles.ruleValue} key={conditionIndex}>
                          <Icon name={condition.icon} size={14} />
                          <span>
                            {condition.label !== "" && `${condition.label} `}
                            {condition.value}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                  {(description.logical !== null ||
                    description.inverted ||
                    otherConditions.length > 0) && (
                    <div className={styles.ruleChips}>
                      {description.logical !== null && (
                        <span className={styles.ruleChip}>
                          <Icon name="filter_list" size={13} />
                          <span className={styles.ruleChipValue}>
                            {description.logical}
                          </span>
                        </span>
                      )}
                      {description.inverted && <Badge tone="medium">NOT</Badge>}
                      {otherConditions.map((condition, conditionIndex) => (
                        <span className={styles.ruleChip} key={conditionIndex}>
                          <Icon name={condition.icon} size={13} />
                          {condition.label !== "" && (
                            <span className={styles.ruleChipLabel}>
                              {condition.label}
                            </span>
                          )}
                          <span className={styles.ruleChipValue}>
                            {condition.value}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className={styles.ruleSide}>
                  <span
                    className={styles.ruleAction}
                    data-tone={description.actionTone}
                    title={description.actionTitle}
                  >
                    <Icon name={description.actionIcon} size={13} />
                    <span className={styles.ruleActionText}>{description.action}</span>
                  </span>
                  <Switch
                    value={entry.enabled}
                    onChange={() => toggle(index)}
                    disabled={busyIndex !== null}
                    label={`${t("Rule")} ${index + 1}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className={cx("row-actions", "dialog-actions", styles.rulesActions)}>
        <Button onClick={props.onClose}>{t("Close")}</Button>
      </div>
    </Dialog>
  );
}
