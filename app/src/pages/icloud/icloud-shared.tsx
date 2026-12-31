import { useMemo } from "react";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type {
  IcloudAccountState,
  IcloudApplyMode,
  IcloudConfig,
  IcloudDeletePlan,
  IcloudDeletePlanGroup,
  IcloudEmail,
  IcloudGlobalConfig,
  IcloudHistoryEntry,
  IcloudSite,
  IcloudState,
  ProxyState,
} from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { proxyNodeOptions } from "@/lib/proxy-node-labels";

export const USAGE = { unknown: "待确认", unused: "未使用", used: "已使用" } as const;
export const REMOTE = { active: "活跃", inactive: "已停用", missing: "云端未找到" } as const;
export const STATUS = {
  not_logged_in: "尚未登录",
  idle: "就绪",
  running: "正在申请",
  deleting: "正在删除",
  cooldown: "冷却中",
  cap_reached: "已达上限",
  needs_login: "需要登录",
  paused: "已暂停",
  uncertain: "结果待核对",
} as const;
export const MODE_LABEL: Record<IcloudApplyMode, string> = {
  single: "每次 1 个",
  batch: "每轮固定数量",
  until_limit: "申请到 iCloud 提示上限",
};
export const DEFAULT_GLOBAL_CONFIG: IcloudGlobalConfig = {
  mode: "until_limit",
  batchSize: 5,
  intervalMinutes: 61,
  maxEmailCount: null,
};
export const MAX_ICLOUD_EMAIL_CAP = 100_000;
export const NETWORK = { direct: "直连", inherit: "跟随网络配置", system: "系统代理" } as const;
export const MISSING_NODE = "原节点已丢失（不可用）";

/** 弹窗与页面共用的提交锁：同一时刻只允许一个写操作。 */
export interface MutationProps {
  disabled: boolean;
  mutating: boolean;
  setMutating: (value: boolean) => void;
}

/** 页面根据进行中的操作与后台删除进度推算出的账号运行状态。 */
export interface AccountRuntime {
  action: keyof typeof ACTION | null;
  busy: boolean;
  running: boolean;
  effectiveStatus: IcloudAccountState["status"];
  deletingNow: boolean;
}

/** 账号卡片与单账号详情共用的输入。 */
export interface AccountPanelProps {
  account: IcloudAccountState;
  runtime: AccountRuntime;
  networkLabel: string;
  disabled: boolean;
  mutating: boolean;
  connected: boolean;
  isDeletingBackground: boolean;
  onPerform: (action: keyof typeof ACTION) => void;
  onStop: () => void;
  onConfig: () => void;
  onRename: () => void;
  onRemove: () => void;
  onAcknowledge: () => void;
}

export function isNodeUnavailable(proxies: ProxyState, id?: string | null): boolean {
  return id != null && !proxies.nodes.some(node => node.id === id && node.enabled && !node.missing);
}

export function IcloudProxySelect({
  id,
  proxyId,
  networkMode,
  disabled,
  onChange,
}: {
  id: string;
  proxyId?: string | null;
  networkMode?: IcloudConfig["networkMode"];
  disabled: boolean;
  onChange: (proxyId: string | null, mode: IcloudConfig["networkMode"]) => void;
}) {
  const proxies = useKeeperStore(s => s.proxies);
  const value = proxyId != null ? `node:${proxyId}` : networkMode ?? "direct";
  const options = useMemo(() => {
    const nodes = proxyNodeOptions(proxies, proxyId ?? undefined);
    return [
      { value: "direct", label: "直连(不走代理)" },
      ...(networkMode ? [
        { value: "inherit", label: NETWORK.inherit },
        { value: "system", label: NETWORK.system },
      ] : []),
      ...nodes.map(node => ({ ...node, value: `node:${node.value}` })),
      ...(proxyId != null && !nodes.some(node => node.value === proxyId)
        ? [{ value: `node:${proxyId}`, label: MISSING_NODE, disabled: true }]
        : []),
    ];
  }, [proxies, proxyId, networkMode]);
  const unavailable = options.find(option => option.value === value)?.disabled;
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>出口节点</Label>
      <SearchableSelect
        id={id}
        label="选择出口节点"
        disabled={disabled}
        value={value}
        onValueChange={next => {
          if (next === "direct" || next === "inherit" || next === "system") {
            onChange(null, next);
          } else {
            onChange(next.slice("node:".length), "direct");
          }
        }}
        options={options}
      />
      {unavailable ? (
        <p className="text-xs text-danger">原节点不可用，请重新选择。不会自动改为直连。</p>
      ) : (
        <p className="text-2xs text-muted">
          {proxyId != null
            ? "登录、同步、自动申请和删除均使用此节点。"
            : value === "direct"
              ? "直连跟随系统网络配置。"
              : "登录、同步、申请和删除均使用此网络模式。"}
        </p>
      )}
    </div>
  );
}

export const SITE_DOMAIN: Record<IcloudSite, string> = {
  cn: "icloud.com.cn",
  global: "icloud.com",
};
export const resolveSite = (site?: IcloudSite): IcloudSite => (site === "global" ? "global" : "cn");
export const ACTION = {
  open: "打开 iCloud",
  close: "关闭浏览器",
  sync: "同步列表",
  create: "申请 1 个",
  runNow: "立即执行一轮",
} as const;
export const ACTION_RUNNING_TEXT: Record<keyof typeof ACTION, string> = {
  open: "正在打开专用 iCloud 浏览器…",
  close: "正在关闭并回收 iCloud 浏览器…",
  sync: "正在同步云端隐藏邮件地址列表…",
  create: "正在向 iCloud 申请 1 个新的隐藏邮件地址…",
  runNow: "正在立即执行本轮申请任务…",
};
export const HISTORY_ACTION_LABELS: Record<string, string> = {
  open: "打开浏览器",
  sync: "同步列表",
  create: "申请邮箱",
  delete: "删除邮箱",
  round: "申请轮次",
  settings: "策略设置",
  reconcile: "结果核对",
};

export const controlSelectClass =
  "h-9 rounded-control border border-subtle bg-sunken px-3 text-xs text-primary focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";
export const filterSelectClass =
  "h-8 rounded-control border border-subtle bg-sunken px-2.5 text-xs text-primary focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
export const time = (value: string | null) => (value ? new Date(value).toLocaleString() : "—");
export const searchText = (value: string) => value.normalize("NFKC").toLocaleLowerCase();

export interface IcloudEmailRow extends IcloudEmail {
  rowKey: string;
  accountId: string;
  accountDisplayName: string;
}

export function emailRowKey(accountId: string, id: string): string {
  return `${accountId}:${id}`;
}

export function selectedEmailText(
  rows: readonly (IcloudEmail & { rowKey?: string })[],
  keys: Set<string>
): string {
  return [
    ...new Set(
      rows.filter(row => keys.has(row.rowKey ?? row.id)).map(row => row.email)
    ),
  ].join("\n");
}

export const MAX_DELETE_BATCH = 5000;

export function parseDeleteInput(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  const invalid = lines.filter(
    line => line.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line)
  );
  const emails = [...new Set(lines.map(line => line.toLowerCase()))];
  return {
    emails,
    error: invalid.length
      ? `邮箱格式有误：${invalid[0]}。请每行填写一个邮箱。`
      : emails.length > MAX_DELETE_BATCH
      ? `单次最多删除 ${MAX_DELETE_BATCH} 个邮箱`
      : "",
  };
}

export function buildLocalDeletePlan(
  accounts: readonly IcloudAccountState[],
  emails: readonly string[]
): IcloudDeletePlan {
  const liveOwner = new Map<string, number>();
  const missingOwner = new Map<string, number>();

  accounts.forEach((acc, index) => {
    for (const row of acc.emails) {
      const normalized = row.email.trim().toLowerCase();
      if (!normalized) continue;
      if (row.remoteState !== "missing") {
        if (!liveOwner.has(normalized)) liveOwner.set(normalized, index);
      } else {
        if (!missingOwner.has(normalized)) missingOwner.set(normalized, index);
      }
    }
  });

  const normalizedEmails: string[] = [];
  const seen = new Set<string>();
  for (const raw of emails) {
    const email = raw.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    normalizedEmails.push(email);
  }

  const buckets: string[][] = accounts.map(() => []);
  const unmatched: string[] = [];
  for (const email of normalizedEmails) {
    const ownerIndex = liveOwner.get(email) ?? missingOwner.get(email);
    if (ownerIndex !== undefined) {
      buckets[ownerIndex]!.push(email);
    } else {
      unmatched.push(email);
    }
  }

  const groups: IcloudDeletePlanGroup[] = [];
  accounts.forEach((acc, index) => {
    const matched = buckets[index]!;
    if (matched.length > 0) {
      groups.push({
        accountId: acc.accountId,
        displayName: acc.displayName,
        emails: matched,
      });
    }
  });

  return {
    total: normalizedEmails.length,
    groups,
    unmatched,
  };
}

export function countUsage(emails: readonly IcloudEmail[]): Record<IcloudEmail["usage"], number> {
  const counts = { unknown: 0, unused: 0, used: 0 };
  for (const email of emails) counts[email.usage] += 1;
  return counts;
}

export function countCloudEmails(emails: readonly IcloudEmail[]): number {
  return emails.filter(row => row.remoteState !== "missing").length;
}

export function isAccountCapReached(acc: IcloudAccountState): boolean {
  if (isAccountNeedsLogin(acc)) return false;
  if (acc.status === "cap_reached") return true;
  const cap = acc.config.maxEmailCount;
  return typeof cap === "number" && cap > 0 && countCloudEmails(acc.emails) >= cap;
}

export function hasAccountStrategyOverrides(config: IcloudConfig): boolean {
  const ov = config.overrides;
  if (!ov) return false;
  return (
    ov.mode != null ||
    ov.batchSize != null ||
    ov.intervalMinutes != null ||
    ov.maxEmailCount != null
  );
}

export function strategySummary(config: IcloudConfig) {
  const mode = config.mode ?? "single";
  const base =
    mode === "batch"
      ? `每轮 ${config.batchSize ?? 5} 个 · 间隔 ${config.intervalMinutes} 分钟`
      : mode === "until_limit"
      ? `申请至限额 · 冷却 ${config.intervalMinutes} 分钟`
      : `每次 1 个 · 间隔 ${config.intervalMinutes} 分钟`;
  return typeof config.maxEmailCount === "number" && config.maxEmailCount > 0
    ? `${base} · 上限 ${config.maxEmailCount} 个`
    : base;
}

export function globalStrategySummary(global: IcloudGlobalConfig) {
  const base =
    global.mode === "batch"
      ? `每轮 ${global.batchSize} 个 · 间隔 ${global.intervalMinutes} 分钟`
      : global.mode === "until_limit"
      ? `申请至限额 · 冷却 ${global.intervalMinutes} 分钟`
      : `每次 1 个 · 间隔 ${global.intervalMinutes} 分钟`;
  return global.maxEmailCount != null
    ? `${base} · 上限 ${global.maxEmailCount} 个`
    : `${base} · 上限不限`;
}

export function statusIndicator(
  status: IcloudState["status"],
  busy: boolean
): { dot: "ok" | "busy" | "needs_login" | "unknown"; badge: "ok" | "info" | "warn" | "neutral" } {
  if (busy || status === "running" || status === "deleting") return { dot: "busy", badge: "info" };
  if (status === "idle" || status === "cap_reached") return { dot: "ok", badge: "ok" };
  if (status === "paused") return { dot: "unknown", badge: "neutral" };
  return { dot: "needs_login", badge: "warn" };
}

export function isAccountNeedsLogin(acc: IcloudAccountState): boolean {
  return !acc.bound || ["not_logged_in", "needs_login"].includes(acc.status);
}

export function scheduleSummaryText(acc: IcloudAccountState): string {
  const needsLogin = isAccountNeedsLogin(acc);
  if (acc.config.enabled && acc.status === "uncertain" && acc.nextRunAt) {
    return `下次自动核对：${time(acc.nextRunAt)}`;
  }
  if (acc.config.enabled && needsLogin) {
    return "下次自动申请：等待登录";
  }
  if (acc.config.enabled && acc.status === "uncertain") {
    return "下次自动申请：等待核对结果";
  }
  if (acc.config.enabled && acc.status === "paused") {
    return "下次自动申请：已暂停，待核对";
  }
  if (isAccountCapReached(acc)) {
    return acc.config.enabled
      ? "下次自动申请：已达上限（暂不排期）"
      : "下次自动申请：未开启（已达上限）";
  }
  return `下次自动申请：${time(acc.nextRunAt)}`;
}

export function accountTabTag(
  acc: IcloudAccountState,
  effectiveStatus: IcloudAccountState["status"],
  accRunning: boolean,
  deletingThisAccount: boolean,
  coolingThisAccount: boolean
): { label: string; variant: "ok" | "info" | "warn" | "neutral" | "accent" } | null {
  if (deletingThisAccount) return { label: "删除中", variant: "info" };
  if (coolingThisAccount) return { label: "冷却中", variant: "warn" };
  if (accRunning || effectiveStatus === "running") return { label: "运行中", variant: "info" };
  if (effectiveStatus === "cooldown" || acc.cooldownUntil) return { label: "冷却中", variant: "warn" };
  if (acc.pendingEmail || effectiveStatus === "uncertain") return { label: "待核对", variant: "warn" };
  if (effectiveStatus === "needs_login") return { label: "需登录", variant: "warn" };
  if (!acc.bound || effectiveStatus === "not_logged_in") return { label: "未登录", variant: "warn" };
  if (effectiveStatus === "paused") return { label: "已暂停", variant: "neutral" };
  if (effectiveStatus === "cap_reached" || isAccountCapReached(acc)) {
    return { label: "已达上限", variant: "ok" };
  }
  if (acc.config.enabled) return { label: "自动", variant: "accent" };
  return null;
}

export interface IcloudActiveDeleteAccount {
  accountId: string;
  displayName: string;
  stage: string;
  total: number;
  processed: number;
  count: number;
  skipped: number;
  failed: number;
  currentEmail: string | null;
  retryAt: string | null;
}

export interface IcloudDeleteProgress {
  total: number;
  processed: number;
  count: number;
  skipped: number;
  failed: number;
  remainingCount: number | null;
  currentAccountId: string | null;
  currentAccountName: string | null;
  currentEmail: string | null;
  retryAt: string | null;
  activeAccounts: IcloudActiveDeleteAccount[];
  remainingEmails: string[];
  failedEmails: string[];
}

export function parseDeleteProgress(result: unknown): IcloudDeleteProgress | null {
  if (!result || typeof result !== "object") return null;
  const raw = result as Record<string, unknown>;
  const total = typeof raw.total === "number" && Number.isFinite(raw.total) ? raw.total : null;
  const processed =
    typeof raw.processed === "number" && Number.isFinite(raw.processed) ? raw.processed : null;
  const count = typeof raw.count === "number" && Number.isFinite(raw.count) ? raw.count : 0;
  const skipped = typeof raw.skipped === "number" && Number.isFinite(raw.skipped) ? raw.skipped : 0;
  const failed = typeof raw.failed === "number" && Number.isFinite(raw.failed) ? raw.failed : 0;
  const remainingCount =
    typeof raw.remainingCount === "number" && Number.isFinite(raw.remainingCount)
      ? raw.remainingCount
      : null;
  if (total === null || processed === null) return null;
  const currentAccountId =
    typeof raw.currentAccountId === "string" && raw.currentAccountId ? raw.currentAccountId : null;
  const currentAccountName =
    typeof raw.currentAccountName === "string" && raw.currentAccountName
      ? raw.currentAccountName
      : null;
  const currentEmail =
    typeof raw.currentEmail === "string" && raw.currentEmail ? raw.currentEmail : null;
  const retryAt = typeof raw.retryAt === "string" && raw.retryAt ? raw.retryAt : null;
  const activeAccounts: IcloudActiveDeleteAccount[] = Array.isArray(raw.activeAccounts)
    ? raw.activeAccounts
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map(item => ({
          accountId: typeof item.accountId === "string" ? item.accountId : "",
          displayName: typeof item.displayName === "string" ? item.displayName : "",
          stage: typeof item.stage === "string" ? item.stage : "deleting",
          total: typeof item.total === "number" && Number.isFinite(item.total) ? item.total : 0,
          processed:
            typeof item.processed === "number" && Number.isFinite(item.processed)
              ? item.processed
              : 0,
          count: typeof item.count === "number" && Number.isFinite(item.count) ? item.count : 0,
          skipped:
            typeof item.skipped === "number" && Number.isFinite(item.skipped) ? item.skipped : 0,
          failed:
            typeof item.failed === "number" && Number.isFinite(item.failed) ? item.failed : 0,
          currentEmail:
            typeof item.currentEmail === "string" && item.currentEmail ? item.currentEmail : null,
          retryAt: typeof item.retryAt === "string" && item.retryAt ? item.retryAt : null,
        }))
        .filter(item => item.accountId.length > 0)
    : [];
  const remainingEmails = Array.isArray(raw.remainingEmails)
    ? raw.remainingEmails.filter((item): item is string => typeof item === "string")
    : [];
  const failedEmails = Array.isArray(raw.failedEmails)
    ? raw.failedEmails.filter((item): item is string => typeof item === "string")
    : [];
  return {
    total,
    processed,
    count,
    skipped,
    failed,
    remainingCount,
    currentAccountId,
    currentAccountName,
    currentEmail,
    retryAt,
    activeAccounts,
    remainingEmails,
    failedEmails,
  };
}

export function parseBatchProgress(
  message: string | undefined,
  config: IcloudConfig
): { current: number; total: number; percent: number } | null {
  if (!message) return null;
  const match = message.match(/已申请\s*(\d+)\s*\/\s*(\d+)/);
  if (match) {
    const current = Number(match[1]);
    const total = Number(match[2]);
    if (total > 0) {
      return { current, total, percent: Math.min(100, Math.round((current / total) * 100)) };
    }
  }
  if ((config.mode ?? "single") === "batch" && /开始/.test(message)) {
    const total = config.batchSize ?? 5;
    return { current: 0, total, percent: 8 };
  }
  return null;
}

export interface AccountConfigDraft {
  enabled: boolean;
  /** null 表示沿用全局 */
  mode: IcloudApplyMode | null;
  /** 空字符串表示沿用全局 */
  batchSizeText: string;
  /** 空字符串表示沿用全局 */
  intervalText: string;
  /** 空字符串表示沿用全局；"0" 表示单账号显式不限制；正整数表示单账号上限 */
  maxEmailCountText: string;
  label: string;
  note: string;
  networkMode: IcloudConfig["networkMode"];
  proxyId: string | null;
  site?: IcloudSite;
}

export interface GlobalConfigDraft {
  mode: IcloudApplyMode;
  batchSizeText: string;
  intervalText: string;
  maxEmailCountText: string;
}

export function parseOptionalIntInRange(
  raw: string,
  min: number,
  max: number
): { value: number | null; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, valid: true };
  if (!/^\d+$/.test(trimmed)) return { value: null, valid: false };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    return { value: null, valid: false };
  }
  return { value: n, valid: true };
}

export function accountConfigToDraft(config: IcloudConfig): AccountConfigDraft {
  if (config.overrides) {
    return {
      enabled: config.enabled,
      mode: config.overrides.mode ?? null,
      batchSizeText:
        config.overrides.batchSize != null ? String(config.overrides.batchSize) : "",
      intervalText:
        config.overrides.intervalMinutes != null ? String(config.overrides.intervalMinutes) : "",
      maxEmailCountText:
        config.overrides.maxEmailCount != null ? String(config.overrides.maxEmailCount) : "",
      label: config.label,
      note: config.note,
      networkMode: config.networkMode,
      proxyId: config.proxyId ?? null,
      site: config.site,
    };
  }
  return {
    enabled: config.enabled,
    mode: config.mode ?? null,
    batchSizeText: config.batchSize != null ? String(config.batchSize) : "",
    intervalText: String(config.intervalMinutes),
    maxEmailCountText: config.maxEmailCount != null ? String(config.maxEmailCount) : "",
    label: config.label,
    note: config.note,
    networkMode: config.networkMode,
    proxyId: config.proxyId ?? null,
    site: config.site,
  };
}

export function globalConfigToDraft(global: IcloudGlobalConfig): GlobalConfigDraft {
  return {
    mode: global.mode,
    batchSizeText: String(global.batchSize),
    intervalText: String(global.intervalMinutes),
    maxEmailCountText: global.maxEmailCount != null ? String(global.maxEmailCount) : "",
  };
}

export interface CombinedHistoryEntry extends IcloudHistoryEntry {
  accountId: string;
  accountDisplayName: string;
}

export const EMPTY_ACCOUNTS: IcloudAccountState[] = [];
