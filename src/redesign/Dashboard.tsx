import { Fragment, useEffect, useState, type ReactNode } from "react";

import { formatBytes, formatMemoryBytes } from "../api/format";
import { useStream } from "../api/stream";
import { navigate, useApi, useNow } from "../app/context";
import {
  loadDashboardCardsConfig,
  orderedEnabledCards,
  saveDashboardCardsConfig,
  type DashboardCardsConfig,
} from "../app/dashboardCards";
import type { DesktopHost } from "../app/desktop";
import { useDesktopHost, useLocalDesktopHost } from "../app/desktop";
import { showError } from "../app/errorStore";
import { usePendingValue } from "../app/hooks";
import { useI18n } from "../app/i18n";
import { useRedesignMode } from "../app/redesign";
import { Icon, type IconName } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { AdaptiveSegmented, IconButton, Sparkline, Switch } from "../components/ui";
import { ServiceStatus_Type } from "../gen/daemon/started_service_pb";
import { CardManagementDialog } from "../views/OverviewView";
import { ProfileCard } from "../views/ProfileViews";
import { formatTimer, useStartedAt } from "./Shell";
import styles from "./Dashboard.module.css";
import { cx } from "../lib/cx";

export function RedesignDashboard(props: {
  serverPicker?: ReactNode;
  serverName?: string;
  serverType?: string;
}) {
  const mode = useRedesignMode();
  const api = useApi();
  const { t } = useI18n();
  const desktopHost = useDesktopHost();
  const host = useLocalDesktopHost();
  const remote = desktopHost !== null && host === null;
  const serviceStatus = useStream(api.serviceStatus);
  const status = useStream(api.status);
  const groups = useStream(api.groups);
  const now = useNow();
  const [cardsConfig, setCardsConfig] = useState<DashboardCardsConfig>(() =>
    loadDashboardCardsConfig(host !== null),
  );
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);

  const statusType = serviceStatus.data.status?.status;
  const started = statusType === ServiceStatus_Type.STARTED;
  const transitioning =
    statusType === ServiceStatus_Type.STARTING || statusType === ServiceStatus_Type.STOPPING;
  const startedAt = useStartedAt(started);
  const timer = startedAt === null ? null : formatTimer(startedAt, now, true);
  const current = status.data.current;
  const trafficAvailable = current?.trafficAvailable ?? false;
  const cards = orderedEnabledCards(cardsConfig);
  const trafficCards = cards.filter(
    (card) => card === "uploadTraffic" || card === "downloadTraffic",
  );
  const detailCards = cards.filter(
    (card) =>
      card === "status" ||
      card === "connections" ||
      card === "systemProxy" ||
      card === "clashMode",
  );
  const showTraffic = started && trafficCards.length > 0;
  const groupsAvailable = started && groups.data.loaded && groups.data.groups.length > 0;

  const stateLabel =
    statusType === ServiceStatus_Type.STARTING
      ? t("Connecting...")
      : statusType === ServiceStatus_Type.STOPPING
        ? t("Service stopping...")
        : statusType === ServiceStatus_Type.FATAL
          ? t("Service failed to start")
          : started
            ? t("Connected")
            : t("Disconnected");

  const toggleService = () => {
    if (host === null || busy || transitioning) {
      return;
    }
    setBusy(true);
    const action = started ? host.service.stop() : host.service.start();
    action
      .catch(showError)
      .finally(() => {
        api.serviceStatus.reconnectNow();
        setBusy(false);
      });
  };

  const onChangeCards = (next: DashboardCardsConfig) => {
    saveDashboardCardsConfig(next);
    setCardsConfig(next);
  };

  const detailsVisible =
    detailCards.length > 0 || groupsAvailable || props.serverPicker != null;

  console.log(detailsVisible)

  const power = (
    <div className={styles.powerBlock}>
      <button
        type="button"
        className={cx(
          styles.power,
          started && styles.powerOn,
          (transitioning || busy) && styles.powerBusy,
          host === null && styles.powerReadOnly,
        )}
        aria-label={
          host === null
            ? remote
              ? t("The remote service is managed on its server")
              : t("Service controls are available in the desktop app")
            : started
              ? t("Disconnect")
              : t("Connect")
        }
        title={
          host === null
            ? remote
              ? t("The remote service is managed on its server")
              : t("Service controls are available in the desktop app")
            : started
              ? t("Disconnect")
              : t("Start")
        }
        disabled={host === null || busy || transitioning}
        onClick={toggleService}
      >
        <span className={styles.powerOuter}>
          <span className={styles.powerInner}>
            <PowerGlyph />
          </span>
        </span>
      </button>
      <div className={cx(styles.stateLabel, started && styles.stateLabelActive)}>{stateLabel}</div>
      {timer !== null && <div className={styles.timer}>{timer}</div>}
    </div>
  );

  const serverCard =
    host === null && props.serverName !== undefined ? (
      <button
        type="button"
        className={styles.serverCard}
        onClick={() => navigate("settings/servers")}
      >
        <Icon name="dns" size={17} />
        <span className={styles.serverCardText}>
          <span className={styles.serverCardName}>{props.serverName}</span>
          <span className={styles.serverCardType}>{props.serverType ?? t("Remote")}</span>
        </span>
        <Icon name="settings" size={15} />
      </button>
    ) : null;

  const traffic = showTraffic ? (
    <div className={cx(styles.traffic, mode === "wide" && styles.trafficWide)}>
      {trafficCards.map((card) =>
        card === "uploadTraffic" ? (
          <TrafficMetric
            key={card}
            label={t("Upload")}
            icon="upload"
            total={trafficAvailable ? formatBytes(Number(current?.uplinkTotal ?? 0)) : "..."}
            speed={trafficAvailable ? `${formatBytes(Number(current?.uplink ?? 0))}/s` : "..."}
            data={status.data.uplinkHistory}
            wide={mode === "wide"}
          />
        ) : (
          <TrafficMetric
            key={card}
            label={t("Download")}
            icon="download"
            total={trafficAvailable ? formatBytes(Number(current?.downlinkTotal ?? 0)) : "..."}
            speed={trafficAvailable ? `${formatBytes(Number(current?.downlink ?? 0))}/s` : "..."}
            data={status.data.downlinkHistory}
            wide={mode === "wide"}
          />
        ),
      )}
    </div>
  ) : null;

  return (
    <>
      <PageHeader
        title={t("Dashboard")}
        actions={
          started ? (
            <IconButton title={t("Dashboard Items")} onClick={() => setManaging(true)}>
              <Icon name="tune" />
            </IconButton>
          ) : undefined
        }
      />
      <div className={styles.page}>
        {mode === "wide" ? (
          <div className={cx(styles.layoutWide, !showTraffic && styles.layoutWideSingle)}>
            <section className={styles.statusCard}>
              {power}
              {host !== null && (
                <div className={styles.profileBlock}>
                  <ProfileCard host={host} variant="compact" />
                </div>
              )}
              {serverCard !== null && (
                <div className={styles.profileBlock}>{serverCard}</div>
              )}
            </section>
            {showTraffic && <div className={styles.trafficColumn}>{traffic}</div>}
          </div>
        ) : (
          <>
            {power}
            {showTraffic && traffic}
          </>
        )}

        {detailsVisible && (
          <section className={styles.detailsCard}>
            {detailCards.map((card) => {
              switch (card) {
                case "status":
                  return (
                    <Fragment key={card}>
                      <DetailRow
                        label={t("Memory")}
                        value={current ? formatMemoryBytes(current.memory) : "—"}
                      />
                      <DetailRow
                        label={t("Goroutines")}
                        value={current ? current.goroutines : "—"}
                      />
                    </Fragment>
                  );
                case "connections":
                  return (
                    <Fragment key={card}>
                      <DetailRow
                        label={t("Inbound")}
                        value={current ? current.connectionsIn : "—"}
                      />
                      <DetailRow
                        label={t("Outbound")}
                        value={current ? current.connectionsOut : "—"}
                      />
                    </Fragment>
                  );
                case "systemProxy":
                  return host !== null ? <SystemProxyRow key={card} host={host} /> : null;
                case "clashMode":
                  return <ClashModeRow key={card} />;
                default:
                  return null;
              }
            })}
            {groupsAvailable && (
              <button
                type="button"
                className={cx(styles.detailRow, styles.detailButton)}
                onClick={() => navigate("groups")}
              >
                <span className={styles.detailLabel}>
                  <Icon name="folder" size={15} />
                  {t("Groups")}
                </span>
                <span className={styles.detailValue}>{groups.data.groups.length}</span>
                <Icon name="keyboard_arrow_right" size={15} />
              </button>
            )}
            {props.serverPicker != null && (
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>
                  <Icon name="dns" size={15} />
                  {t("Server")}
                </span>
                <div className={styles.detailControl}>{props.serverPicker}</div>
              </div>
            )}
          </section>
        )}
        {mode !== "wide" &&
          (host !== null ? (
            <div className={styles.profileBlock}>
              <ProfileCard host={host} variant="compact" />
            </div>
          ) : (
            serverCard !== null && <div className={styles.profileBlock}>{serverCard}</div>
          ))}
      </div>
      {managing && (
        <CardManagementDialog
          config={cardsConfig}
          desktop={host !== null}
          onChange={onChangeCards}
          onClose={() => setManaging(false)}
        />
      )}
    </>
  );
}

function TrafficMetric(props: {
  label: string;
  icon: IconName;
  total: string;
  speed: string;
  data: number[];
  wide: boolean;
}) {
  return (
    <div className={cx(styles.metric, props.wide && styles.metricWide)}>
      <div className={styles.metricHead}>
        <span className={styles.metricLabel}>
          <Icon name={props.icon} size={12} />
          {props.label}
        </span>
        <span className={styles.metricTotal}>{props.total}</span>
      </div>
      <div className={styles.metricSpeed}>{props.speed}</div>
      <div className={styles.sparkline}>
        <Sparkline
          data={props.data}
          height={props.wide ? 132 : 34}
          color="var(--rd-text)"
          fillOpacity={0.08}
          strokeWidth={1.4}
        />
      </div>
    </div>
  );
}

function DetailRow(props: { label: string; value: ReactNode }) {
  return (
    <div className={styles.detailRow}>
      <span className={styles.detailLabel}>{props.label}</span>
      <span className={styles.detailValue}>{props.value}</span>
    </div>
  );
}

function SystemProxyRow(props: { host: DesktopHost }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stale = false;
    props.host.systemProxy
      .status()
      .then((value) => {
        if (!stale) {
          setStatus(value);
        }
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [props.host]);

  if (status === null || !status.available) {
    return null;
  }

  return (
    <div className={styles.detailRow}>
      <span className={styles.detailLabel}>
        <Icon name="router" size={15} />
        {t("System HTTP Proxy")}
      </span>
      <Switch
        label={t("System HTTP Proxy")}
        value={status.enabled}
        disabled={busy}
        onChange={(value) => {
          setBusy(true);
          props.host.systemProxy
            .setEnabled(value)
            .then(() => props.host.systemProxy.status())
            .then(setStatus)
            .catch(showError)
            .finally(() => setBusy(false));
        }}
      />
    </div>
  );
}

function ClashModeRow() {
  const api = useApi();
  const { t } = useI18n();
  const clashMode = useStream(api.clashMode);
  const [currentMode, setPendingMode] = usePendingValue(clashMode.data.currentMode);
  if (clashMode.data.modeList.length <= 1) {
    return null;
  }
  return (
    <div className={cx(styles.detailRow, styles.detailRowStacked)}>
      <span className={styles.detailLabel}>{t("Clash Mode")}</span>
      <div className={styles.modeControl}>
        <AdaptiveSegmented
          options={clashMode.data.modeList.map((mode) => ({ value: mode, label: mode }))}
          value={currentMode}
          onChange={(mode) => {
            setPendingMode(mode);
            api.setClashMode(mode).catch((error: unknown) => {
              setPendingMode(null);
              showError(error);
            });
          }}
        />
      </div>
    </div>
  );
}

function PowerGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="64"
      height="64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v9" />
      <path d="M7.05 5.64a8 8 0 1 0 9.9 0" />
    </svg>
  );
}
