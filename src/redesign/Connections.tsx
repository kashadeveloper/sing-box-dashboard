import { Code } from "@connectrpc/connect";
import { memo, useMemo, useState } from "react";

import type { ConnectionRow } from "../api/daemon";
import { formatBytes } from "../api/format";
import { useStream } from "../api/stream";
import {
  loadConnectionSortMode,
  loadConnectionStateFilter,
  saveConnectionSortMode,
  saveConnectionStateFilter,
  type ConnectionSortMode,
  type ConnectionStateFilter,
} from "../app/connectionPreferences";
import { useApi } from "../app/context";
import { showError } from "../app/errorStore";
import { useI18n, type MessageKey } from "../app/i18n";
import { useRedesignMode } from "../app/redesign";
import { PageHeader } from "../components/PageHeader";
import { StreamStates } from "../components/StreamBanner";
import {
  Badge,
  DetailShell,
  EmptyState,
  MenuItem,
  MenuLabel,
  OthersMenu,
  SearchInput,
} from "../components/ui";
import { ServiceStatus_Type } from "../gen/daemon/started_service_pb";
import { ConnectionDetailBody } from "../views/ConnectionsView";
import styles from "./Connections.module.css";
import { cx } from "../lib/cx";

const STATE_OPTIONS: { value: ConnectionStateFilter; label: MessageKey }[] = [
  { value: "active", label: "Active" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

const SORT_OPTIONS: { value: ConnectionSortMode; label: MessageKey }[] = [
  { value: "date", label: "By date" },
  { value: "traffic", label: "By traffic" },
  { value: "trafficTotal", label: "By traffic total" },
];

const EMPTY_MESSAGES: Record<ConnectionStateFilter, MessageKey> = {
  active: "No active connections",
  closed: "No closed connections",
  all: "No connections",
};

export function RedesignConnections() {
  const api = useApi();
  const mode = useRedesignMode();
  const { t } = useI18n();
  const connections = useStream(api.connections);
  const serviceStatus = useStream(api.serviceStatus);
  const [stateFilter, setStateFilter] = useState<ConnectionStateFilter>(loadConnectionStateFilter);
  const [sortMode, setSortMode] = useState<ConnectionSortMode>(loadConnectionSortMode);
  const [search, setSearch] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);

  const started = serviceStatus.data.status?.status === ServiceStatus_Type.STARTED;

  const rows = useMemo(() => {
    const result: ConnectionRow[] = [];
    for (const row of connections.data.rows.values()) {
      if (stateFilter === "active" && row.closedAt !== null) {
        continue;
      }
      if (stateFilter === "closed" && row.closedAt === null) {
        continue;
      }
      if (!matchesSearch(row, search)) {
        continue;
      }
      result.push(row);
    }
    result.sort((left, right) => {
      switch (sortMode) {
        case "traffic": {
          const leftRate = left.uplinkRate + left.downlinkRate;
          const rightRate = right.uplinkRate + right.downlinkRate;
          if (rightRate !== leftRate) {
            return rightRate - leftRate;
          }
          break;
        }
        case "trafficTotal": {
          const leftTotal = left.uplinkTotal + left.downlinkTotal;
          const rightTotal = right.uplinkTotal + right.downlinkTotal;
          if (rightTotal !== leftTotal) {
            return rightTotal > leftTotal ? 1 : -1;
          }
          break;
        }
        default:
          break;
      }
      const leftCreated = Number(left.connection.createdAt);
      const rightCreated = Number(right.connection.createdAt);
      return rightCreated - leftCreated;
    });
    return result;
  }, [connections.data.rows, stateFilter, sortMode, search]);

  const detailRow = detailId !== null ? (connections.data.rows.get(detailId) ?? null) : null;
  const detailActive = detailRow?.closedAt === null;
  const detail = detailRow && (
    <DetailShell
      backLabel={t("Connections")}
      title={t("Connection")}
      accessory={
        <Badge tone={detailActive ? "good" : "danger"}>
          {detailActive ? t("Active") : t("Closed")}
        </Badge>
      }
      onClose={() => setDetailId(null)}
    >
      <ConnectionDetailBody row={detailRow} onClose={() => setDetailId(null)} />
    </DetailShell>
  );

  if (mode === "compact" && detail) {
    return detail;
  }

  const actions = started ? (
    <OthersMenu>
      <MenuLabel>{t("State")}</MenuLabel>
      {STATE_OPTIONS.map((option) => (
        <MenuItem
          key={option.value}
          checked={stateFilter === option.value}
          onSelect={() => {
            setStateFilter(option.value);
            saveConnectionStateFilter(option.value);
          }}
        >
          {t(option.label)}
        </MenuItem>
      ))}
      <div className="menu-divider" />
      <MenuLabel>{t("Sort By")}</MenuLabel>
      {SORT_OPTIONS.map((option) => (
        <MenuItem
          key={option.value}
          checked={sortMode === option.value}
          onSelect={() => {
            setSortMode(option.value);
            saveConnectionSortMode(option.value);
          }}
        >
          {t(option.label)}
        </MenuItem>
      ))}
      <div className="menu-divider" />
      <MenuItem
        danger
        icon="close"
        onSelect={() => {
          void api.closeAllConnections().catch(showError);
        }}
      >
        {t("Close All Connections")}
      </MenuItem>
    </OthersMenu>
  ) : undefined;

  return (
    <div className={cx("page", styles.page)}>
      <PageHeader title={t("Connections")} actions={actions} />
      {!started ? (
        <EmptyState icon="swap_vert">{t("Service not started")}</EmptyState>
      ) : (
        <>
          <div className={cx(styles.toolbar, mode === "wide" && styles.toolbarWide)}>
            <SearchInput value={search} onChange={setSearch} />
          </div>
          {connections.errorCode === Code.Unimplemented && connections.phase === "error" && (
            <div className="hint" style={{ marginBottom: 12 }}>
              {t("Connection tracking requires the Clash API to be configured in the running instance.")}
            </div>
          )}
          <StreamStates
            snapshot={connections}
            loaded={connections.data.loaded}
            empty={rows.length === 0}
            emptyIcon="swap_vert"
            emptyMessage={t(
              search.trim() !== "" ? "No matching connections" : EMPTY_MESSAGES[stateFilter],
            )}
          />
          {rows.length > 0 &&
            (mode === "wide" ? (
              <div className={styles.table}>
                <div className={styles.tableHead}>
                  <span>{t("Protocol")}</span>
                  <span>{t("Domain")}</span>
                  <span>{t("Inbound column")}</span>
                  <span>{t("Route column")}</span>
                  <span>
                    {t("Speed")} ↑ ↓
                  </span>
                  <span>
                    {t("Total")} ↑ ↓
                  </span>
                  <span>{t("Connection status")}</span>
                </div>
                {rows.slice(0, 500).map((row) => (
                  <WideConnectionRow key={row.connection.id} row={row} onOpen={setDetailId} />
                ))}
              </div>
            ) : (
              <div className={styles.cards}>
                {rows.slice(0, 500).map((row) => (
                  <ConnectionCard key={row.connection.id} row={row} onOpen={setDetailId} />
                ))}
              </div>
            ))}
          {rows.length > 500 && (
            <div className="hint" style={{ textAlign: "center", padding: 8 }}>
              {t("Showing first {limit} of {count} connections", {
                limit: 500,
                count: rows.length,
              })}
            </div>
          )}
        </>
      )}
      {detail}
    </div>
  );
}

function matchesSearch(row: ConnectionRow, search: string): boolean {
  const query = search.trim();
  if (query === "") {
    return true;
  }
  const connection = row.connection;
  for (const token of query.split(/\s+/)) {
    const separator = token.indexOf(":");
    let matched: boolean;
    if (separator > 0) {
      const key = token.slice(0, separator).toLowerCase();
      const value = token.slice(separator + 1).toLowerCase();
      switch (key) {
        case "network":
          matched = connection.network.toLowerCase() === value;
          break;
        case "inbound":
          matched = connection.inbound.toLowerCase().includes(value);
          break;
        case "inbound.type":
          matched = connection.inboundType.toLowerCase().includes(value);
          break;
        case "source":
          matched = connection.source.toLowerCase().includes(value);
          break;
        case "destination":
          matched = connection.destination.toLowerCase().includes(value);
          break;
        case "outbound":
          matched = connection.outbound.toLowerCase().includes(value);
          break;
        default:
          matched = plainMatch(row, token.toLowerCase());
          break;
      }
    } else {
      matched = plainMatch(row, token.toLowerCase());
    }
    if (!matched) {
      return false;
    }
  }
  return true;
}

function plainMatch(row: ConnectionRow, query: string): boolean {
  const connection = row.connection;
  return (
    connection.destination.toLowerCase().includes(query) ||
    connection.domain.toLowerCase().includes(query) ||
    connection.source.toLowerCase().includes(query) ||
    connection.outbound.toLowerCase().includes(query)
  );
}

function routeOf(row: ConnectionRow): string {
  const chain = [...row.connection.chainList].reverse();
  return chain[0] ?? row.connection.outbound;
}

function isLive(row: ConnectionRow): boolean {
  return row.closedAt === null && row.uplinkRate + row.downlinkRate > 0;
}

const ConnectionCard = memo(function ConnectionCard(props: {
  row: ConnectionRow;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const row = props.row;
  const connection = row.connection;
  const active = row.closedAt === null;
  const live = isLive(row);
  return (
    <button
      type="button"
      className={cx(styles.card, live && styles.cardLive)}
      onClick={() => props.onOpen(connection.id)}
    >
      <div className={styles.cardHead}>
        <Badge>{connection.network.toUpperCase()}</Badge>
        <span className={styles.domain}>{connection.domain || connection.destination}</span>
        <span className={styles.spacer} />
        <span className={cx(styles.state, active ? styles.stateActive : styles.stateClosed)}>
          <span className={styles.stateDot} />
          {active ? t("Active") : t("Closed")}
        </span>
      </div>
      <div className={styles.cardRow}>
        <span className={cx(styles.rates, live && styles.ratesLive)}>
          ↑ {formatBytes(row.uplinkRate)}/s ↓ {formatBytes(row.downlinkRate)}/s
        </span>
        <span className={styles.totals}>
          ↑ {formatBytes(row.uplinkTotal)} ↓ {formatBytes(row.downlinkTotal)}
        </span>
        <span className={styles.route}>{routeOf(row)}</span>
      </div>
    </button>
  );
});

const WideConnectionRow = memo(function WideConnectionRow(props: {
  row: ConnectionRow;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const row = props.row;
  const connection = row.connection;
  const active = row.closedAt === null;
  const live = isLive(row);
  const chain = [...connection.chainList].reverse();
  return (
    <button
      type="button"
      className={cx(styles.tableRow, live && styles.tableRowLive)}
      onClick={() => props.onOpen(connection.id)}
    >
      <span>
        <Badge>{connection.network.toUpperCase()}</Badge>
      </span>
      <span className={styles.domain}>{connection.domain || connection.destination}</span>
      <span className={styles.mono}>{connection.inbound}</span>
      <span className={styles.mono}>{active ? (chain[0] ?? connection.outbound) : chain.join(" / ")}</span>
      <span className={cx(styles.mono, live && styles.ratesLive)}>
        ↑ {formatBytes(row.uplinkRate)}/s ↓ {formatBytes(row.downlinkRate)}/s
      </span>
      <span className={styles.mono}>
        ↑ {formatBytes(row.uplinkTotal)} ↓ {formatBytes(row.downlinkTotal)}
      </span>
      <span className={cx(styles.state, active ? styles.stateActive : styles.stateClosed)}>
        <span className={styles.stateDot} />
        {active ? t("Active") : t("Closed")}
      </span>
    </button>
  );
});
