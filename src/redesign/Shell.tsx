import { useEffect, useState, type ReactNode } from "react";

import { formatUptime } from "../api/format";
import { useStream } from "../api/stream";
import { useSupportsCapability } from "../app/capabilities";
import { navigate, useApi, useNow } from "../app/context";
import { useI18n } from "../app/i18n";
import { useRedesignMode } from "../app/redesign";
import { Icon, type IconName } from "../components/Icon";
import { ToolbarSlotsProvider } from "../components/PageHeader";
import { Spinner } from "../components/ui";
import { ServiceStatus_Type } from "../gen/daemon/started_service_pb";
import { TaildropNavBadge } from "../views/TaildropView";
import styles from "./Shell.module.css";
import { cx } from "../lib/cx";

interface ShellProps {
  page: string;
  title: ReactNode;
  started: boolean;
  children: ReactNode;
}

interface NavEntry {
  page: string;
  label: string;
  icon: IconName;
  active: boolean;
  accessory?: ReactNode;
}

export function RedesignShell(props: ShellProps) {
  const mode = useRedesignMode();
  const { t } = useI18n();
  const api = useApi();
  const serviceStatus = useStream(api.serviceStatus);
  const supportsTaildrop = useSupportsCapability("taildrop");
  const [lead, setLead] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);

  const statusType = serviceStatus.data.status?.status;
  const started = props.started || statusType === ServiceStatus_Type.STARTED;
  const activePage = (page: string) => {
    if (page === "overview") {
      return props.page === "overview";
    }
    if (page === "connections" || page === "logs") {
      return props.page === page;
    }
    return props.page.startsWith(page);
  };

  const entries: NavEntry[] = [
    {
      page: "overview",
      label: t("Dashboard"),
      icon: "dashboard",
      active: activePage("overview"),
    },
    {
      page: "connections",
      label: t("Connections"),
      icon: "swap_vert",
      active: activePage("connections"),
    },
    {
      page: "logs",
      label: t("Logs"),
      icon: "text_snippet",
      active: activePage("logs"),
    },
    {
      page: "tools",
      label: t("Tools"),
      icon: "terminal",
      active: activePage("tools"),
      accessory: started && supportsTaildrop ? <TaildropNavBadge /> : undefined,
    },
    {
      page: "settings",
      label: t("Settings"),
      icon: "settings",
      active: activePage("settings"),
    },
  ];

  const body = (
    <ToolbarSlotsProvider lead={lead} end={end} redesign>
      {mode === "wide" ? (
        <div className={styles.wideRoot}>
          <aside className={styles.sidebar}>
            <div className={styles.sidebarBrand}>
              <span className={styles.brandMark} aria-hidden="true">
                s
              </span>
              <span className={styles.brandName}>sing-box</span>
            </div>
            <nav className={styles.sidebarNav} aria-label={t("Toggle navigation")}>
              {entries.map((entry) => (
                <button
                  type="button"
                  key={entry.page}
                  className={cx(styles.sidebarItem, entry.active && styles.sidebarItemActive)}
                  aria-current={entry.active ? "page" : undefined}
                  onClick={() => navigate(entry.page)}
                >
                  <Icon name={entry.icon} size={18} />
                  <span>{entry.label}</span>
                  {entry.accessory !== undefined && (
                    <span className={styles.navAccessory}>{entry.accessory}</span>
                  )}
                </button>
              ))}
            </nav>
            <StatusPill started={started} className={styles.sidebarStatus} wide />
          </aside>
          <div className={styles.wideColumn}>
            <header className={styles.wideHeader}>
              <div className={styles.leadSlot} ref={setLead} />
              <h1 className={styles.wideTitle}>{props.title}</h1>
              <div className={styles.headerSpacer} />
              <div className={styles.endSlot} ref={setEnd} />
            </header>
            <main className={styles.wideContent}>{props.children}</main>
          </div>
        </div>
      ) : (
        <div className={styles.compactRoot}>
          <header className={styles.compactHeader}>
            <div className={styles.leadSlot} ref={setLead} />
            {props.page === "overview" && (
              <span className={styles.brandMark} aria-hidden="true">
                s
              </span>
            )}
            <h1 className={styles.compactTitle}>{props.title}</h1>
            {started && props.page !== "overview" && (
              <StatusPill started={started} className={styles.headerStatus} />
            )}
            <div className={styles.headerSpacer} />
            <div className={styles.endSlot} ref={setEnd} />
          </header>
          <main className={styles.compactContent}>{props.children}</main>
          <nav className={styles.bottomNav} aria-label={t("Toggle navigation")}>
            {entries.map((entry) => (
              <button
                type="button"
                key={entry.page}
                className={cx(styles.bottomItem, entry.active && styles.bottomItemActive)}
                aria-label={entry.label}
                aria-current={entry.active ? "page" : undefined}
                title={entry.label}
                onClick={() => navigate(entry.page)}
              >
                <Icon name={entry.icon} size={21} />
                {entry.accessory !== undefined && (
                  <span className={styles.navAccessory}>{entry.accessory}</span>
                )}
              </button>
            ))}
          </nav>
        </div>
      )}
    </ToolbarSlotsProvider>
  );

  return body;
}

function StatusPill(props: { started: boolean; className?: string; wide?: boolean }) {
  const { t } = useI18n();
  const now = useNow();
  const startedAt = useStartedAt(props.started);
  const text = props.started
    ? startedAt !== null
      ? props.wide
        ? `${t("Connected")} · ${formatTimer(startedAt, now, true)}`
        : formatTimer(startedAt, now, false)
      : t("Connected")
    : t("Disconnected");
  return (
    <span
      className={cx(styles.statusPill, props.started && styles.statusPillActive, props.className)}
    >
      <span className={styles.statusDot} />
      {text}
    </span>
  );
}

export function useStartedAt(started: boolean): number | null {
  const api = useApi();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!started) {
      setStartedAt(null);
      return;
    }
    let stale = false;
    api
      .getStartedAt()
      .then((value) => {
        if (!stale) {
          setStartedAt(value);
        }
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [api, started]);
  return startedAt;
}

export function formatTimer(startedAt: number, now: number, paddedHours: boolean): string {
  const value = formatUptime(startedAt, now);
  const parts = value.split(":").map((part) => part.trim());
  const seconds = parts.pop() ?? "0";
  const minutes = parts.pop() ?? "0";
  const hours = parts.pop() ?? "0";
  const pad = (part: string) => part.padStart(2, "0");
  if (!paddedHours) {
    return hours === "0" ? `${pad(minutes)}:${pad(seconds)}` : `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function RedesignSetupShell(props: { children: ReactNode }) {
  return (
    <div className={styles.compactRoot}>
      <header className={styles.compactHeader}>
        <span className={styles.brandMark} aria-hidden="true">
          s
        </span>
        <span className={styles.compactTitle}>sing-box</span>
        <div className={styles.headerSpacer} />
      </header>
      <main className={styles.compactContent}>{props.children}</main>
    </div>
  );
}

export function ReconnectPill(props: { compact?: boolean }) {
  const api = useApi();
  const { t } = useI18n();
  const serviceStatus = useStream(api.serviceStatus);
  if (serviceStatus.phase === "active") {
    return null;
  }
  return (
    <div
      className={cx(styles.reconnectPill, props.compact && styles.reconnectPillCompact)}
      role="status"
    >
      <Spinner />
      {t("Reconnecting...")}
    </div>
  );
}
