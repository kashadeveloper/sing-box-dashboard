import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  createServerId,
  normalizeServerUrl,
  removeServer,
  serverDisplayName,
  upsertServer,
  type Server,
  type ServersState,
} from "../api/config";
import { formatBytes, formatClockTime, formatDurationMs } from "../api/format";
import { useStream } from "../api/stream";
import { navigate, useApi } from "../app/context";
import { useDesktopHost, useLocalDesktopHost } from "../app/desktop";
import type {
  DesktopApiRequestLogEntry,
  DesktopApiState,
  DesktopHost,
  DesktopSettingsState,
  DesktopUpdateTrack,
} from "../app/desktop";
import {
  loadDisableDeprecatedWarnings,
  saveDisableDeprecatedWarnings,
} from "../app/deprecatedWarnings";
import { showError } from "../app/errorStore";
import { ServiceStatus_Type } from "../gen/daemon/started_service_pb";
import { LanguageSelect, useI18n } from "../app/i18n";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { ReachabilityIndicator, useServerReachability } from "../components/ReachabilityIndicator";
import { AdaptiveSegmented, Button, Dialog, EmptyState, Field, IconButton, MenuItem, MenuLink, NavRow, SecretInput, Select, Spinner, useContextMenu } from "../components/ui";
import {
  DEFAULT_DARK_THEME_NAME,
  DEFAULT_LIGHT_THEME_NAME,
  loadTerminalConfig,
  saveTerminalConfig,
  type TerminalConfig,
} from "../lib/tailscaleSSH";
import { parseCustomTheme, type Scheme, type TerminalThemeEntry } from "../lib/terminalTheme";
import { openUpdateDialog, useUpdatesState } from "./UpdateViews";
import styles from "./SettingsView.module.css";
import { cx } from "../lib/cx";

export function SettingsView() {
  const { t } = useI18n();
  const host = useDesktopHost();
  const localHost = useLocalDesktopHost();

  return (
    <div className="page">
      <PageHeader title={t("Settings")} />
      <div className="settings-stack">
        <div className="nav-list">
          {host === null && (
            <NavRow
              icon="tune"
              title={t("Preferences")}
              onClick={() => navigate("settings/preferences")}
            />
          )}
          {host !== null && (
            <NavRow icon="info" title={t("App")} onClick={() => navigate("settings/app")} />
          )}
          {localHost !== null && (
            <NavRow
              icon="memory"
              title={t("Core")}
              onClick={() => navigate("settings/core")}
            />
          )}
          {host !== null && (
            <NavRow
              icon="api"
              title={t("API")}
              onClick={() => navigate("settings/api")}
            />
          )}
          <NavRow
            icon="dns"
            title={host !== null ? t("Remote Control") : t("Servers")}
            onClick={() => navigate("settings/servers")}
          />
        </div>
        <div>
          <div className="list-section-title">{t("About")}</div>
          <div className="nav-list">
            <NavRow
              icon="description"
              title={t("Documentation")}
              href="https://sing-box.sagernet.org"
              contextMenu={
                host !== null ? (
                  <>
                    <MenuLink href="https://sing-box.sagernet.org/configuration/">
                      {t("Configuration")}
                    </MenuLink>
                  </>
                ) : undefined
              }
            />
            <NavRow
              icon="code"
              title={t("Source Code") + " (fork)"}
              href={
                host !== null
                  ? "https://github.com/kashadeveloper/sing-box-for-desktop"
                  : "https://github.com/kashadeveloper/sing-box-dashboard"
              }
              contextMenu={
                host !== null ? (
                  <MenuLink href="https://github.com/kashadeveloper/sing-box-dashboard/releases">
                    {t("Releases") + " (fork)"}
                  </MenuLink>
                ) : undefined
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppSettingsView() {
  const host = useDesktopHost();
  if (host === null) {
    return null;
  }
  return <AppSettingsContent host={host} />;
}

export function ApiSettingsView() {
  const host = useDesktopHost();
  if (host === null) {
    return null;
  }
  return <ApiSettingsContent host={host} />;
}

function ApiSettingsContent({ host }: { host: DesktopHost }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"settings" | "logs">("settings");
  const [apiState, setApiState] = useState<DesktopApiState | null>(null);
  const [portInput, setPortInput] = useState("");
  const [savingEnabled, setSavingEnabled] = useState(false);
  const [savingPort, setSavingPort] = useState(false);
  const [regeneratingToken, setRegeneratingToken] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);
  const copyResetTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyResetTimer.current !== null) {
        window.clearTimeout(copyResetTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    let stale = false;
    host.api
      .getState()
      .then((value) => {
        if (!stale) {
          setApiState(value);
          setPortInput(String(value.port));
        }
      })
      .catch(showError);
    return () => {
      stale = true;
    };
  }, [host]);

  const refreshState = () =>
    host.api
      .getState()
      .then(setApiState)
      .catch(showError);

  const toggleEnabled = () => {
    if (apiState === null) {
      return;
    }
    const value = !apiState.enabled;
    setApiState({ ...apiState, enabled: value });
    setSavingEnabled(true);
    host.api
      .setEnabled(value)
      .then(refreshState)
      .catch((error) => {
        showError(error);
        return refreshState();
      })
      .finally(() => setSavingEnabled(false));
  };

  const commitPort = () => {
    if (apiState === null || savingPort) {
      return;
    }
    const value = Number(portInput);
    if (value === apiState.port) {
      return;
    }
    setSavingPort(true);
    host.api
      .setPort(value)
      .then(() => host.api.getState())
      .then((next) => {
        setApiState(next);
        setPortInput(String(next.port));
      })
      .catch((error) => {
        showError(error);
        setPortInput(String(apiState.port));
      })
      .finally(() => setSavingPort(false));
  };

  const regenerateToken = () => {
    setRegeneratingToken(true);
    host.api
      .regenerateToken()
      .catch(showError)
      .finally(() => setRegeneratingToken(false));
  };

  const copyConnectionString = () => {
    host.api
      .copyConnectionString()
      .then(() => {
        setTokenCopied(true);
        if (copyResetTimer.current !== null) {
          window.clearTimeout(copyResetTimer.current);
        }
        copyResetTimer.current = window.setTimeout(() => {
          setTokenCopied(false);
          copyResetTimer.current = null;
        }, 700);
      })
      .catch(showError);
  };

  return (
    <div className="page">
      <SettingsPageHeader title={t("API")} />
      <div className="settings-stack">
        <AdaptiveSegmented
          options={[
            { value: "settings", label: t("Settings") },
            { value: "logs", label: t("API Logs") },
          ]}
          value={tab}
          onChange={(value) => setTab(value as "settings" | "logs")}
        />
        {tab === "settings" ? (
          apiState === null ? (
            <Spinner />
          ) : (
            <div className={styles.settingsList}>
              <div className="settings-row">
                <span className="settings-row-label">{t("Start Automatically")}</span>
                <button
                  type="button"
                  className={apiState.enabled ? "switch on" : "switch"}
                  role="switch"
                  aria-checked={apiState.enabled}
                  aria-label={t("Start Automatically")}
                  disabled={savingEnabled}
                  onClick={toggleEnabled}
                />
              </div>
              <div className="settings-row">
                <span className="settings-row-label">{t("Port")}</span>
                <input
                  className={cx("input", styles.portInput)}
                  value={portInput}
                  inputMode="numeric"
                  aria-label={t("Port")}
                  disabled={savingPort}
                  onChange={(event) => setPortInput(event.target.value)}
                  onBlur={commitPort}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
              <div className="settings-row">
                <span className="settings-row-label">{t("Access Token")}</span>
                <IconButton
                  title={t("Copy")}
                  aria-label={t("Copy")}
                  active={tokenCopied}
                  className={tokenCopied ? styles.copyButtonCopied : undefined}
                  onClick={copyConnectionString}
                >
                  <Icon name={tokenCopied ? "check" : "content_copy"} size={16} />
                </IconButton>
              </div>
              <button
                type="button"
                className={cx("settings-row", styles.destructiveRow)}
                disabled={regeneratingToken}
                onClick={regenerateToken}
              >
                <span className="settings-row-label">{t("Regenerate Token")}</span>
                {regeneratingToken && <Spinner />}
              </button>
              <button type="button" className={cx("settings-row", styles.actionRow)}>
                <span className="settings-row-label">{t("Restart Server")}</span>
              </button>
            </div>
          )
        ) : (
          <ApiLogsPanel host={host} />
        )}
      </div>
    </div>
  );
}

const MAX_API_LOG_ENTRIES = 500;

function requestStatusClass(status: number): string | undefined {
  if (status >= 500) {
    return styles.logStatusError;
  }
  if (status >= 400) {
    return styles.logStatusWarning;
  }
  if (status >= 300) {
    return styles.logStatusInfo;
  }
  if (status >= 200) {
    return styles.logStatusSuccess;
  }
  return undefined;
}

function ApiLogsPanel({ host }: { host: DesktopHost }) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<DesktopApiRequestLogEntry[] | null>(null);
  const [clearing, setClearing] = useState(false);
  const viewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stale = false;
    const unsubscribe = host.api.onRequestLogChanged((event) => {
      if (event.type === "reset") {
        setEntries([]);
        return;
      }
      setEntries((current) => {
        const next = [...(current ?? []), ...event.entries];
        return next.length > MAX_API_LOG_ENTRIES
          ? next.slice(next.length - MAX_API_LOG_ENTRIES)
          : next;
      });
    });
    host.api
      .getRequestLog()
      .then((log) => {
        if (!stale) {
          setEntries(log);
        }
      })
      .catch(showError);
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [host]);

  useEffect(() => {
    if (entries !== null) {
      const view = viewRef.current;
      if (view) {
        view.scrollTop = view.scrollHeight;
      }
    }
  }, [entries]);

  const clearLogs = () => {
    setClearing(true);
    host.api
      .clearRequestLog()
      .then(() => setEntries([]))
      .catch(showError)
      .finally(() => setClearing(false));
  };

  return (
    <div className={styles.apiLogs}>
      <div className={styles.logsToolbar}>
        <span className={styles.logsCount}>
          {t("Requests")}: {entries?.length ?? 0}
        </span>
        <Button
          disabled={clearing || entries === null || entries.length === 0}
          onClick={clearLogs}
        >
          {clearing ? <Spinner /> : <Icon name="delete" size={14} />}
          {t("Clear Logs")}
        </Button>
      </div>
      <div className={styles.logTable}>
        <div className={styles.logHeader}>
          <span>{t("Time")}</span>
          <span>{t("Method")}</span>
          <span>{t("Path")}</span>
          <span>{t("Status")}</span>
          <span className={styles.logDuration}>{t("Duration")}</span>
        </div>
        <div className={styles.logBody} ref={viewRef}>
          {entries === null ? (
            <div className={styles.logEmpty}>
              <Spinner />
            </div>
          ) : entries.length === 0 ? (
            <EmptyState icon="text_snippet">{t("No requests yet")}</EmptyState>
          ) : (
            entries.map((entry) => (
              <div className={styles.logRow} key={entry.id}>
                <span className={styles.logTime}>{formatClockTime(entry.timestamp)}</span>
                <span className={styles.logMethod}>{entry.method}</span>
                <span className={styles.logPath} title={entry.path}>
                  {entry.path}
                </span>
                <span className={cx(styles.logStatus, requestStatusClass(entry.status))}>
                  {entry.status}
                </span>
                <span className={styles.logDuration}>
                  {formatDurationMs(entry.durationMs)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function AppSettingsContent({ host }: { host: DesktopHost }) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<DesktopSettingsState | null>(null);
  const [cacheSize, setCacheSize] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  const [savingOpenAtLogin, setSavingOpenAtLogin] = useState(false);

  useEffect(() => {
    let stale = false;
    host.settings
      .get()
      .then((value) => {
        if (!stale) {
          setSettings(() => value);
        }
      })
      .catch(showError);
    host.settings
      .cacheSize()
      .then((value) => {
        if (!stale) {
          setCacheSize(() => value);
        }
      })
      .catch(showError);
    return () => {
      stale = true;
    };
  }, [host]);

  const clearCache = () => {
    setClearing(true);
    host.settings
      .clearCache()
      .then(() => host.settings.cacheSize())
      .then(setCacheSize)
      .catch(showError)
      .finally(() => setClearing(false));
  };

  const refreshOpenAtLogin = () =>
    host.settings.get().then(({ openAtLogin }) => {
      setSettings((current) =>
        current === null ? current : { ...current, openAtLogin },
      );
    });

  return (
    <div className="page">
      <SettingsPageHeader title={t("App")} />
      <div className="settings-stack">
        {settings === null ? (
          <Spinner />
        ) : (
          <>
            <div className={styles.settingsList}>
              <div className="settings-row">
                <span className="settings-row-label">{t("Language")}</span>
                <LanguageSelect />
              </div>
              <div className="settings-row">
                <span className="settings-row-label">{t("Start At Login")}</span>
                <button
                  type="button"
                  className={settings.openAtLogin ? "switch on" : "switch"}
                  role="switch"
                  aria-checked={settings.openAtLogin}
                  aria-label={t("Start At Login")}
                  disabled={savingOpenAtLogin}
                  onClick={() => {
                    const value = !settings.openAtLogin;
                    setSettings({ ...settings, openAtLogin: value });
                    setSavingOpenAtLogin(true);
                    host.settings
                      .setOpenAtLogin(value)
                      .then(refreshOpenAtLogin)
                      .catch((error) => {
                        showError(error);
                        return refreshOpenAtLogin().catch(showError);
                      })
                      .finally(() => setSavingOpenAtLogin(false));
                  }}
                />
              </div>
              <div className="settings-row">
                <span className="settings-row-label">{t("Enable Tray")}</span>
                <button
                  type="button"
                  className={settings.trayEnabled ? "switch on" : "switch"}
                  role="switch"
                  aria-checked={settings.trayEnabled}
                  aria-label={t("Enable Tray")}
                  onClick={() => {
                    const value = !settings.trayEnabled;
                    setSettings({
                      ...settings,
                      trayEnabled: value,
                    });
                    host.settings.setTrayEnabled(value).catch(showError);
                  }}
                />
              </div>
              {settings.trayEnabled && (
                <div className="settings-row">
                  <span className="settings-row-label">{t("Keep Tray in Background")}</span>
                  <button
                    type="button"
                    className={settings.trayInBackground ? "switch on" : "switch"}
                    role="switch"
                    aria-checked={settings.trayInBackground}
                    aria-label={t("Keep Tray in Background")}
                    onClick={() => {
                      const value = !settings.trayInBackground;
                      setSettings({ ...settings, trayInBackground: value });
                      host.settings.setTrayInBackground(value).catch(showError);
                    }}
                  />
                </div>
              )}
              <div className="settings-row">
                <span className="settings-row-label">{t("Cache Size")}</span>
                {cacheSize === null ? (
                  <Spinner />
                ) : (
                  <span className="nav-row-detail">{formatBytes(cacheSize)}</span>
                )}
              </div>
              {cacheSize !== null && cacheSize > 0 && (
                <button
                  type="button"
                  className={cx("settings-row", styles.destructiveRow)}
                  disabled={clearing}
                  onClick={clearCache}
                >
                  <span className="settings-row-label">{t("Clear Cache")}</span>
                  {clearing && <Spinner />}
                </button>
              )}
            </div>
            <UpdateSettingsSection host={host} />
            <div>
              <div className="list-section-title">Tailscale</div>
              <div className="nav-list">
                <NavRow
                  icon="terminal"
                  title={t("Terminal Configuration")}
                  onClick={() => navigate("settings/preferences/terminal")}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function UpdateSettingsSection({ host }: { host: DesktopHost }) {
  const { t } = useI18n();
  const updates = useUpdatesState(host);
  const [noUpdatesVisible, setNoUpdatesVisible] = useState(false);
  const [githubTokenVisible, setGitHubTokenVisible] = useState(false);
  const [githubToken, setGitHubToken] = useState("");
  const [githubTokenLoading, setGitHubTokenLoading] = useState(false);
  const [githubTokenSaving, setGitHubTokenSaving] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null)

  useEffect(() => {
    if (updates == null || !updates.supported) return;
    let cancelled = false;
    host
      .appVersion()
      .then((version) => {
        if (!cancelled) setAppVersion(version);
      })
      .catch(showError);
    return () => {
      cancelled = true;
    };
  }, [host, updates]);


  if (updates === null || !updates.supported) {
    return null;
  }

  const checkNow = () => {
    host.updates
      .check()
      .then((info) => {
        if (info !== null) {
          openUpdateDialog();
        } else {
          setNoUpdatesVisible(true);
        }
      })
      .catch(showError);
  };

  const editGitHubToken = () => {
    setGitHubToken("");
    setGitHubTokenVisible(true);
    setGitHubTokenLoading(true);
    host.updates
      .getGitHubToken()
      .then(setGitHubToken)
      .catch((error) => {
        setGitHubTokenVisible(false);
        showError(error);
      })
      .finally(() => setGitHubTokenLoading(false));
  };

  const saveGitHubToken = () => {
    setGitHubTokenSaving(true);
    host.updates
      .setGitHubToken(githubToken)
      .then(() => setGitHubTokenVisible(false))
      .catch(showError)
      .finally(() => setGitHubTokenSaving(false));
  };

  const githubTokenBusy = githubTokenLoading || githubTokenSaving;

  return (
    <div>
      <div className="list-section-title">{t("Update")}</div>
      <div className={styles.settingsList}>
        <div className="settings-row">
          <span className="settings-row-label">{t("Update Track")}</span>
          <Select<DesktopUpdateTrack>
            inline
            options={[
              { value: "stable", label: t("Stable") },
              { value: "beta", label: t("Beta") },
            ]}
            value={updates.track}
            onChange={(track) => {
              void host.updates.setTrack(track).catch(showError);
            }}
          />
        </div>
        <div className="settings-row">
          <span className="settings-row-label">{t("Version")}</span>
          <span className="nav-row-detail">{appVersion ?? "-"}</span>
        </div>
        <button type="button" className="settings-row" onClick={editGitHubToken}>
          <span className="settings-row-label">{t("GitHub Token")}</span>
          <Icon name="keyboard_arrow_right" size={14} />
        </button>
        <div className="settings-row">
          <span className="settings-row-label">{t("Automatic Update Check")}</span>
          <button
            type="button"
            className={updates.checkUpdateEnabled ? "switch on" : "switch"}
            role="switch"
            aria-checked={updates.checkUpdateEnabled}
            aria-label={t("Automatic Update Check")}
            onClick={() => {
              void host.updates
                .setCheckUpdateEnabled(!updates.checkUpdateEnabled)
                .catch(showError);
            }}
          />
        </div>
        <button
          type="button"
          className="settings-row"
          disabled={updates.checking}
          onClick={checkNow}
        >
          <span className="settings-row-label">{t("Check Update")}</span>
          {updates.checking && <Spinner />}
        </button>
        {updates.info !== null && (
          <button type="button" className="settings-row" onClick={openUpdateDialog}>
            <span className="settings-row-label">
              {t("New version available: {version}", { version: updates.info.versionName })}
            </span>
            <Icon name="keyboard_arrow_right" size={14} />
          </button>
        )}
      </div>
      {noUpdatesVisible && (
        <Dialog onClose={() => setNoUpdatesVisible(false)}>
          <h3>{t("Check Update")}</h3>
          <p className="dialog-message">{t("No updates available")}</p>
          <div className="row-actions dialog-actions">
            <Button variant="primary" onClick={() => setNoUpdatesVisible(false)}>
              {t("Ok")}
            </Button>
          </div>
        </Dialog>
      )}
      {githubTokenVisible && (
        <Dialog
          onClose={() => {
            if (!githubTokenBusy) {
              setGitHubTokenVisible(false);
            }
          }}
        >
          <h3>{t("GitHub Token")}</h3>
          {githubTokenLoading ? (
            <Spinner />
          ) : (
            <Field label={t("GitHub Token")}>
              <SecretInput
                value={githubToken}
                placeholder={t("Get higher GitHub API rate limits")}
                disabled={githubTokenSaving}
                onChange={setGitHubToken}
              />
            </Field>
          )}
          <div className="row-actions dialog-actions">
            <Button disabled={githubTokenBusy} onClick={() => setGitHubTokenVisible(false)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={githubTokenBusy}
              onClick={saveGitHubToken}
            >
              {t("Save")}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function SettingsPageHeader(props: {
  title: string;
  action?: ReactNode;
  back?: string;
  backLabel?: string;
}) {
  const { t } = useI18n();
  const back = props.back ?? "settings";
  return (
    <PageHeader
      title={props.title}
      actions={props.action}
      back={{ label: props.backLabel ?? t("Settings"), onClick: () => navigate(back) }}
    />
  );
}

export function CoreView() {
  const host = useLocalDesktopHost();
  if (host === null) {
    return null;
  }
  return <CoreViewContent host={host} />;
}

function CoreViewContent({ host }: { host: DesktopHost }) {
  const { t } = useI18n();
  const api = useApi();
  const serviceStatus = useStream(api.serviceStatus);
  const [coreVersion, setCoreVersion] = useState<string | null>(null);
  const [securitySettings, setSecuritySettings] = useState<{
    available: boolean;
    insecureModeEnabled: boolean;
  } | null>(null);
  const [savingInsecureMode, setSavingInsecureMode] = useState(false);
  const [dataSize, setDataSize] = useState<number | "unavailable" | null>(null);
  const [disableWarnings, setDisableWarnings] = useState(loadDisableDeprecatedWarnings);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const copyMenu = useContextMenu(
    <MenuItem
      icon="content_copy"
      onSelect={() => {
        void navigator.clipboard.writeText(coreVersion ?? "").catch(showError);
      }}
    >
      {t("Copy")}
    </MenuItem>,
  );

  const running =
    serviceStatus.data.status?.status === ServiceStatus_Type.STARTED ||
    serviceStatus.data.status?.status === ServiceStatus_Type.STARTING;

  const loadInfo = useCallback(() => {
    setCoreVersion(null);
    host.core
      .info()
      .then((value) => setCoreVersion(value.version))
      .catch(showError);
  }, [host]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const refreshSecuritySettings = useCallback(
    () => host.core.securitySettings().then(setSecuritySettings),
    [host],
  );

  useEffect(() => {
    refreshSecuritySettings().catch(showError);
  }, [refreshSecuritySettings]);

  const refreshSize = useCallback(() => {
    setDataSize(null);
    host.core
      .workingDirectory()
      .then((value) => setDataSize(value.size))
      .catch(() => setDataSize("unavailable"));
  }, [host]);

  useEffect(() => {
    refreshSize();
  }, [refreshSize]);

  const destroy = () => {
    setBusy(true);
    host.core
      .destroyWorkingDirectory()
      .then(() => {
        setConfirming(false);
        loadInfo();
        refreshSize();
      })
      .catch(showError)
      .finally(() => setBusy(false));
  };

  return (
    <div className="page">
      <SettingsPageHeader title={t("Core")} />
      <div className="settings-stack">
        {coreVersion === null ? (
          <Spinner />
        ) : (
          <>
            <div className={styles.settingsList}>
              <div className="settings-row" {...copyMenu.triggerProps}>
                <span className="settings-row-label">{t("Version")}</span>
                <span className="nav-row-detail">{coreVersion}</span>
                {copyMenu.element}
              </div>
              <div className="settings-row">
                <span className="settings-row-label">{t("Data Size")}</span>
                {dataSize === null ? (
                  <Spinner />
                ) : dataSize === "unavailable" ? (
                  <span className={styles.fieldError}>{t("Unavailable")}</span>
                ) : (
                  <span className="nav-row-detail">{formatBytes(dataSize)}</span>
                )}
              </div>
            </div>
            {securitySettings?.available && (
              <div>
                <div className="list-section-title">{t("Security")}</div>
                <div className={styles.settingsList}>
                  <div className="settings-row">
                    <div className={styles.rowText}>
                      <span className="settings-row-label">{t("Insecure Mode")}</span>
                      <span className="hint">
                        {t("Allow configurations to use privileges unrelated to networking.")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={securitySettings.insecureModeEnabled ? "switch on" : "switch"}
                      role="switch"
                      aria-checked={securitySettings.insecureModeEnabled}
                      aria-label={t("Insecure Mode")}
                      disabled={savingInsecureMode}
                      onClick={() => {
                        const enabled = !securitySettings.insecureModeEnabled;
                        setSecuritySettings({ ...securitySettings, insecureModeEnabled: enabled });
                        setSavingInsecureMode(true);
                        host.core
                          .setInsecureModeEnabled(enabled)
                          .then(refreshSecuritySettings)
                          .catch((error) => {
                            showError(error);
                            return refreshSecuritySettings().catch(showError);
                          })
                          .finally(() => setSavingInsecureMode(false));
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
            {coreVersion.includes("-") && (
              <div>
                <div className="list-section-title">{t("Beta Settings")}</div>
                <div className={styles.settingsList}>
                  <div className="settings-row">
                    <div className={styles.rowText}>
                      <span className="settings-row-label">{t("Disable Deprecated Warnings")}</span>
                      <span className="hint">
                        {t("Do not show warnings about usages of deprecated features.")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={disableWarnings ? "switch on" : "switch"}
                      role="switch"
                      aria-checked={disableWarnings}
                      aria-label={t("Disable Deprecated Warnings")}
                      onClick={() => {
                        const value = !disableWarnings;
                        setDisableWarnings(value);
                        saveDisableDeprecatedWarnings(value);
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
            <div>
              <div className="list-section-title">{t("Working Directory")}</div>
              <div className={styles.settingsList}>
                <button
                  type="button"
                  className={cx("settings-row", styles.destructiveRow)}
                  disabled={busy}
                  onClick={() => (running ? setConfirming(true) : destroy())}
                >
                  <span className="settings-row-label">{t("Destroy")}</span>
                  {busy && !confirming && <Spinner />}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      {confirming && (
        <Dialog onClose={() => (busy ? undefined : setConfirming(false))}>
          <h3>{t("Service is Running")}</h3>
          <p className="dialog-message">
            {t("The service must be stopped before destroying the working directory.")}
          </p>
          <div className="row-actions dialog-actions">
            <Button onClick={() => setConfirming(false)} disabled={busy}>
              {t("Cancel")}
            </Button>
            <Button variant="danger" onClick={destroy} disabled={busy}>
              {busy ? <Spinner /> : t("Stop Service and Continue")}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function PreferencesView() {
  const { t } = useI18n();
  return (
    <div className="page">
      <SettingsPageHeader title={t("Preferences")} />
      <div className="settings-stack">
        <div className={styles.settingsList}>
          <div className="settings-row">
            <Icon name="language" size={15} />
            <span className="settings-row-label">{t("Language")}</span>
            <LanguageSelect />
          </div>
        </div>
        <div>
          <div className="list-section-title">Tailscale</div>
          <div className="nav-list">
            <NavRow
              icon="terminal"
              title={t("Terminal Configuration")}
              onClick={() => navigate("settings/preferences/terminal")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

const FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32];

const FONT_FAMILIES = [
  "Menlo",
  "Monaco",
  "SF Mono",
  "Consolas",
  "Cascadia Code",
  "Fira Code",
  "JetBrains Mono",
  "Source Code Pro",
  "IBM Plex Mono",
  "Roboto Mono",
  "Ubuntu Mono",
  "Courier New",
];

const CUSTOM_THEME_PLACEHOLDER = `{
  "background": "#1e1e1e",
  "foreground": "#d4d4d4",
  "cursor": "#d4d4d4",
  "selectionBackground": "#264f78"
}`;

function ThemeSchemeSection(props: {
  scheme: Scheme;
  name: string;
  custom: string;
  onChange: (patch: Partial<TerminalConfig>) => void;
}) {
  const { t } = useI18n();
  const { scheme, name, custom } = props;
  const isDark = scheme === "dark";
  const isCustom = name === "";
  const remembered = useRef(
    name || (isDark ? DEFAULT_DARK_THEME_NAME : DEFAULT_LIGHT_THEME_NAME),
  );
  const invalid = isCustom && custom.trim() !== "" && parseCustomTheme(custom) === null;

  const setName = (value: string) => {
    if (value !== "") {
      remembered.current = value;
    }
    props.onChange(isDark ? { darkThemeName: value } : { lightThemeName: value });
  };

  return (
    <div>
      <div className="list-section-title">{isDark ? t("Dark") : t("Light")}</div>
      <div className={styles.settingsList}>
        <button
          type="button"
          className="settings-row"
          disabled={isCustom}
          onClick={() => navigate(`settings/preferences/terminal/theme/${scheme}`)}
        >
          <span className="settings-row-label">{t("Theme")}</span>
          <span className="nav-row-detail">{isCustom ? t("Custom theme") : name}</span>
          <span className="settings-row-chevron">
            <Icon name="keyboard_arrow_right" size={14} />
          </span>
        </button>
        <div className="settings-row">
          <span className="settings-row-label">{t("Custom theme")}</span>
          <button
            type="button"
            className={isCustom ? "switch on" : "switch"}
            role="switch"
            aria-checked={isCustom}
            aria-label={t("Custom theme")}
            onClick={() => setName(isCustom ? remembered.current : "")}
          />
        </div>
        {isCustom && (
          <button
            type="button"
            className="settings-row"
            onClick={() => navigate(`settings/preferences/terminal/custom/${scheme}`)}
          >
            <span className="settings-row-label">{t("Edit custom theme")}</span>
            {invalid && <span className={styles.fieldError}>{t("Invalid theme JSON")}</span>}
            <span className="settings-row-chevron">
              <Icon name="keyboard_arrow_right" size={14} />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

export function TerminalConfigurationView() {
  const { t } = useI18n();
  const host = useDesktopHost();
  const [config, setConfig] = useState<TerminalConfig>(loadTerminalConfig);

  const update = (patch: Partial<TerminalConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveTerminalConfig(next);
  };

  return (
    <div className="page">
      <SettingsPageHeader
        title={t("Terminal Configuration")}
        back={host !== null ? "settings/app" : "settings/preferences"}
        backLabel={host !== null ? t("App") : t("Preferences")}
      />
      <div className="settings-stack">
        <ThemeSchemeSection
          scheme="light"
          name={config.lightThemeName}
          custom={config.lightThemeCustom}
          onChange={update}
        />
        <ThemeSchemeSection
          scheme="dark"
          name={config.darkThemeName}
          custom={config.darkThemeCustom}
          onChange={update}
        />
        <div>
          <div className="list-section-title">{t("Font")}</div>
          <div className={styles.settingsList}>
            <div className="settings-row">
              <span className="settings-row-label">{t("Font family")}</span>
              <Select
                inline
                options={[
                  { value: "", label: t("Default") },
                  ...FONT_FAMILIES.map((family) => ({ value: family, label: family })),
                ]}
                value={config.fontFamily}
                onChange={(fontFamily) => update({ fontFamily })}
              />
            </div>
            <div className="settings-row">
              <span className="settings-row-label">{t("Font size")}</span>
              <Select
                inline
                options={FONT_SIZES.map((size) => ({ value: size, label: String(size) }))}
                value={config.fontSize}
                onChange={(fontSize) => update({ fontSize })}
              />
            </div>
          </div>
        </div>
        <div>
          <div className="list-section-title">{t("Symbol Bar")}</div>
          <div className={styles.settingsList}>
            <div className="settings-row">
              <span className="settings-row-label">{t("Always show")}</span>
              <button
                type="button"
                className={config.symbolBarAlwaysShow ? "switch on" : "switch"}
                role="switch"
                aria-checked={config.symbolBarAlwaysShow}
                aria-label={t("Always show")}
                onClick={() => update({ symbolBarAlwaysShow: !config.symbolBarAlwaysShow })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TerminalThemeEditorView(props: { scheme: Scheme }) {
  const { t } = useI18n();
  const isDark = props.scheme === "dark";
  const [value, setValue] = useState(() => {
    const config = loadTerminalConfig();
    return isDark ? config.darkThemeCustom : config.lightThemeCustom;
  });
  const invalid = value.trim() !== "" && parseCustomTheme(value) === null;

  return (
    <div className="page">
      <SettingsPageHeader
        title={t("Custom theme")}
        back="settings/preferences/terminal"
        backLabel={t("Terminal Configuration")}
      />
      <div className="settings-stack">
        <textarea
          className={cx("input", styles.themeEditor)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={CUSTOM_THEME_PLACEHOLDER}
          value={value}
          onChange={(event) => {
            const next = event.target.value;
            setValue(() => next);
            const latest = loadTerminalConfig();
            saveTerminalConfig(
              isDark ? { ...latest, darkThemeCustom: next } : { ...latest, lightThemeCustom: next },
            );
          }}
        />
        {invalid && <span className={styles.fieldError}>{t("Invalid theme JSON")}</span>}
        <p className={styles.themeEditorNote}>
          {t("Colors use the xterm.js theme format.")}{" "}
          <a
            href="https://xtermjs.org/docs/api/terminal/interfaces/itheme/"
            target="_blank"
            rel="noreferrer"
          >
            {t("Learn more")}
          </a>
        </p>
      </div>
    </div>
  );
}

function ThemePreview({ theme }: { theme: TerminalThemeEntry["theme"] }) {
  const fg = theme.foreground;
  const color = (value?: string) => value ?? fg;
  return (
    <span className={styles.themePreview} style={{ background: theme.background, color: fg }}>
      <span className={styles.themePreviewLine}>
        <span style={{ color: color(theme.green) }}>➜</span>{" "}
        <span style={{ color: color(theme.cyan) }}>~/project</span>{" "}
        <span style={{ color: color(theme.blue) }}>git:(</span>
        <span style={{ color: color(theme.red) }}>main</span>
        <span style={{ color: color(theme.blue) }}>)</span>
      </span>
      <span className={styles.themePreviewLine}>
        <span style={{ color: color(theme.yellow) }}>$</span>{" "}
        <span>npm</span> <span style={{ color: color(theme.magenta) }}>run</span>{" "}
        <span style={{ color: color(theme.green) }}>build</span>
      </span>
    </span>
  );
}

export function TerminalThemePickerView(props: { scheme: Scheme }) {
  const { t } = useI18n();
  const current =
    props.scheme === "dark"
      ? loadTerminalConfig().darkThemeName
      : loadTerminalConfig().lightThemeName;
  const [query, setQuery] = useState("");
  const [themes, setThemes] = useState<TerminalThemeEntry[] | null>(null);

  useEffect(() => {
    let active = true;
    void import("../lib/terminalThemes").then((module) => {
      if (active) {
        setThemes(
          module.TERMINAL_THEMES.filter((entry) => entry.isDark === (props.scheme === "dark")),
        );
      }
    });
    return () => {
      active = false;
    };
  }, [props.scheme]);

  const filtered = useMemo(() => {
    if (!themes) {
      return [];
    }
    const needle = query.trim().toLowerCase();
    return needle === ""
      ? themes
      : themes.filter((entry) => entry.name.toLowerCase().includes(needle));
  }, [themes, query]);

  const select = (name: string) => {
    const latest = loadTerminalConfig();
    saveTerminalConfig(
      props.scheme === "dark"
        ? { ...latest, darkThemeName: name }
        : { ...latest, lightThemeName: name },
    );
    navigate("settings/preferences/terminal");
  };

  return (
    <div className="page">
      <SettingsPageHeader
        title={props.scheme === "dark" ? t("Dark") : t("Light")}
        back="settings/preferences/terminal"
        backLabel={t("Terminal Configuration")}
      />
      <div className="settings-stack">
        <div className="search-input">
          <Icon name="search" size={14} />
          <input
            className="input"
            placeholder={t("Search themes")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {themes === null ? (
          <div className={styles.themePickerLoading}>
            <Spinner />
          </div>
        ) : (
          <div className={styles.settingsList}>
            {filtered.map((entry) => (
              <button
                type="button"
                key={entry.name}
                className={cx("settings-row", styles.themePickerRow)}
                onClick={() => select(entry.name)}
              >
                <ThemePreview theme={entry.theme} />
                <span className="settings-row-label">{entry.name}</span>
                {entry.name === current && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ServersView(props: {
  serversState: ServersState;
  onServersChange: (state: ServersState) => void;
}) {
  const { t } = useI18n();
  const host = useDesktopHost();
  const { servers } = props.serversState;
  const [editing, setEditing] = useState<Server | "new" | null>(null);

  const saveServer = (server: Server) => {
    props.onServersChange(upsertServer(props.serversState, server));
    setEditing(null);
  };

  const deleteServer = (id: string) => {
    props.onServersChange(removeServer(props.serversState, id));
    setEditing(null);
  };

  return (
    <div className="page">
      <SettingsPageHeader
        title={host !== null ? t("Remote Control") : t("Servers")}
        action={
          <IconButton
            aria-label={t("New Server")}
            title={t("New Server")}
            onClick={() => setEditing("new")}
          >
            <Icon name="add" size={18} />
          </IconButton>
        }
      />
      <div>
        {host !== null && <div className="list-section-title">{t("Servers")}</div>}
        <div className="nav-list">
          {servers.length === 0 ? (
            <div className={styles.emptyRow}>{t("No servers")}</div>
          ) : (
            servers.map((server) => (
              <button
                type="button"
                className={styles.serverItem}
                key={server.id}
                onClick={() => setEditing(server)}
              >
                <span className={styles.serverItemText}>
                  <span className="server-row-name">{serverDisplayName(server)}</span>
                  <span className="server-row-url">{server.url}</span>
                </span>
                <span className="settings-row-chevron">
                  <Icon name="keyboard_arrow_right" size={14} />
                </span>
              </button>
            ))
          )}
        </div>
      </div>
      {editing !== null && (
        <ServerDialog
          server={editing === "new" ? null : editing}
          canDelete={editing !== "new" && servers.length > 0}
          onSave={saveServer}
          onDelete={deleteServer}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

export function ServerDialog(props: {
  server: Server | null;
  canDelete: boolean;
  onSave: (server: Server) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(props.server?.name ?? "");
  const [url, setUrl] = useState(props.server?.url ?? "");
  const [secret, setSecret] = useState(props.server?.secret ?? "");
  const reachability = useServerReachability(url, secret);

  const normalizedUrl = normalizeServerUrl(url);
  const valid = normalizedUrl !== "";

  return (
    <Dialog onClose={props.onClose}>
      <h3>{props.server ? t("Edit Server") : t("New Server")}</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) {
            return;
          }
          props.onSave({
            id: props.server?.id ?? createServerId(),
            name: name.trim(),
            url: normalizedUrl,
            secret,
          });
        }}
      >
        <Field label={t("Name")}>
          <input
            className="input"
            value={name}
            placeholder={t("Optional")}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label={t("URL")}>
          <input
            className="input"
            value={url}
            placeholder={t("Required")}
            onChange={(event) => setUrl(event.target.value)}
          />
        </Field>
        <Field label={t("Secret")}>
          <SecretInput value={secret} placeholder={t("Optional")} onChange={setSecret} />
        </Field>
        <ReachabilityIndicator reachability={reachability} url={url} />
        <div className="row-actions dialog-actions">
          {props.server && props.canDelete && (
            <Button
              variant="danger"
              style={{ marginInlineEnd: "auto" }}
              onClick={() => props.onDelete(props.server!.id)}
            >
              {t("Delete")}
            </Button>
          )}
          <Button onClick={props.onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" type="submit" disabled={!valid}>
            {t("Save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
