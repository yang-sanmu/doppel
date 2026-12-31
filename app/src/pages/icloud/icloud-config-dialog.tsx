import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type {
  IcloudAccountState,
  IcloudApplyMode,
  IcloudConfigSavePayload,
  IcloudGlobalConfig,
  IcloudSite,
} from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { notify } from "@/lib/notify";
import {
  IcloudProxySelect,
  MAX_ICLOUD_EMAIL_CAP,
  MODE_LABEL,
  accountConfigToDraft,
  controlSelectClass,
  countCloudEmails,
  globalStrategySummary,
  isNodeUnavailable,
  parseOptionalIntInRange,
  resolveSite,
  type AccountConfigDraft,
  type MutationProps,
} from "./icloud-shared";

interface IcloudConfigDialogProps extends MutationProps {
  /** 正在编辑的账号；为 null 时弹窗关闭。 */
  account: IcloudAccountState | null;
  globalConfig: IcloudGlobalConfig;
  accountBusy: boolean;
  loadError: boolean;
  onClose: () => void;
}

/** 单账号申请策略设置弹窗。草稿状态保存在内部表单里，击键不会重渲染整页。 */
export function IcloudConfigDialog({ account, onClose, ...props }: IcloudConfigDialogProps) {
  return (
    <Dialog
      open={account !== null}
      onOpenChange={open => {
        if (!open && !props.mutating) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto scroll-slim">
        <DialogHeader>
          <DialogTitle>申请设置</DialogTitle>
          <DialogDescription>
            {account ? `账号：${account.displayName} · ` : ""}
            配置账号出口节点、申请策略、单账号邮箱上限与固定标签；策略项留空或选择“沿用全局”将自动跟随全局配置。
          </DialogDescription>
        </DialogHeader>
        {account && (
          <IcloudConfigForm key={account.accountId} account={account} onClose={onClose} {...props} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function IcloudConfigForm({
  account,
  globalConfig,
  accountBusy,
  loadError,
  disabled,
  mutating,
  setMutating,
  onClose,
}: IcloudConfigDialogProps & { account: IcloudAccountState }) {
  const proxies = useKeeperStore(s => s.proxies);
  const saveIcloudConfig = useKeeperStore(s => s.saveIcloudConfig);
  const [draft, setDraft] = useState<AccountConfigDraft>(() =>
    accountConfigToDraft(account.config)
  );
  const [dirty, setDirty] = useState(false);
  const [siteTouched, setSiteTouched] = useState(false);

  // 云端配置在弹窗打开期间变化：未改动时整体跟随；已改动时只同步未手动修改过的访问站点
  useEffect(() => {
    if (!dirty) {
      setDraft(accountConfigToDraft(account.config));
      return;
    }
    if (!siteTouched) {
      setDraft(current =>
        current.site !== account.config.site ? { ...current, site: account.config.site } : current
      );
    }
  }, [account.config, dirty, siteTouched]);

  const changeDraft = (patch: Partial<AccountConfigDraft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };

  const proxyChanged = (draft.proxyId ?? null) !== (account.config.proxyId ?? null);
  const invalidNewBinding = proxyChanged && isNodeUnavailable(proxies, draft.proxyId);

  const parsedDraftBatch = parseOptionalIntInRange(draft.batchSizeText, 1, 5);
  const parsedDraftInterval = parseOptionalIntInRange(draft.intervalText, 1, 1440);
  const parsedDraftMaxEmails = parseOptionalIntInRange(
    draft.maxEmailCountText,
    0,
    MAX_ICLOUD_EMAIL_CAP
  );
  const effectiveDraftMode: IcloudApplyMode =
    draft.mode ??
    (account.config.overrides ? globalConfig.mode : account.config.mode ?? "single");
  const effectiveDraftBatchSize = parsedDraftBatch.value ?? globalConfig.batchSize;
  const effectiveDraftInterval = parsedDraftInterval.value ?? globalConfig.intervalMinutes;
  const effectiveDraftMaxEmails =
    parsedDraftMaxEmails.value === null
      ? globalConfig.maxEmailCount
      : parsedDraftMaxEmails.value === 0
      ? null
      : parsedDraftMaxEmails.value;
  const draftHasAnyOverride =
    draft.mode !== null ||
    draft.batchSizeText.trim() !== "" ||
    draft.intervalText.trim() !== "" ||
    draft.maxEmailCountText.trim() !== "";
  const draftValidationError =
    effectiveDraftMode === "batch" && !parsedDraftBatch.valid
      ? "每轮申请数量需为 1 到 5 的整数，或留空沿用全局"
      : !parsedDraftInterval.valid
      ? "申请间隔需为 1 到 1440 的整数（分钟），或留空沿用全局"
      : !parsedDraftMaxEmails.valid
      ? `单账号邮箱上限需为 0 到 ${MAX_ICLOUD_EMAIL_CAP} 的整数（0 表示单独不限制，留空沿用全局）`
      : "";

  const saveConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mutating || disabled || invalidNewBinding || draftValidationError) return;
    setMutating(true);
    try {
      const prevOverrides = account.config.overrides;
      const hadModeOverride = prevOverrides
        ? prevOverrides.mode != null
        : account.config.mode != null;
      const hadBatchOverride = prevOverrides
        ? prevOverrides.batchSize != null
        : account.config.batchSize != null;
      const hadIntervalOverride = prevOverrides
        ? prevOverrides.intervalMinutes != null
        : true;
      const hadMaxOverride = prevOverrides
        ? prevOverrides.maxEmailCount != null
        : account.config.maxEmailCount != null;

      const payload: IcloudConfigSavePayload = {
        enabled: draft.enabled,
        label: draft.label,
        note: draft.note,
        networkMode: draft.networkMode,
      };
      if (draft.mode !== null) payload.mode = draft.mode;
      else if (hadModeOverride) payload.mode = null;

      if (parsedDraftBatch.valid) {
        if (parsedDraftBatch.value !== null) payload.batchSize = parsedDraftBatch.value;
        else if (hadBatchOverride) payload.batchSize = null;
      }

      if (parsedDraftInterval.value !== null) payload.intervalMinutes = parsedDraftInterval.value;
      else if (hadIntervalOverride) payload.intervalMinutes = null;

      if (parsedDraftMaxEmails.value !== null) payload.maxEmailCount = parsedDraftMaxEmails.value;
      else if (hadMaxOverride) payload.maxEmailCount = null;

      if (siteTouched && draft.site) payload.site = draft.site;
      // 省略 proxyId 只保留原绑定，显式 null 才解绑。
      if (proxyChanged) payload.proxyId = draft.proxyId;

      await saveIcloudConfig(account.accountId, payload);
      onClose();
      notify.success("申请设置已保存");
    } catch (error) {
      notify.error("保存设置失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <form noValidate onSubmit={event => void saveConfig(event)} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-subtle bg-sunken/70 px-3 py-2 text-xs">
        <span className="text-secondary tabular">
          当前全局：{globalStrategySummary(globalConfig)}
        </span>
        {draftHasAnyOverride && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-2xs text-accent"
            disabled={disabled || accountBusy || loadError || mutating}
            onClick={() =>
              changeDraft({
                mode: null,
                batchSizeText: "",
                intervalText: "",
                maxEmailCountText: "",
              })
            }
          >
            <RotateCcw className="size-3" />
            全部恢复沿用全局
          </Button>
        )}
      </div>

      <fieldset
        disabled={disabled || accountBusy || loadError || mutating}
        className="grid gap-3.5 sm:grid-cols-2"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="icloud-mode">申请模式</Label>
            {draft.mode === null ? (
              <span className="text-2xs text-muted">沿用全局</span>
            ) : (
              <button
                type="button"
                className="text-2xs text-accent hover:underline cursor-pointer"
                onClick={() => changeDraft({ mode: null })}
              >
                恢复沿用全局
              </button>
            )}
          </div>
          <select
            id="icloud-mode"
            className={`${controlSelectClass} w-full`}
            value={draft.mode ?? "__global__"}
            onChange={event => {
              const raw = event.target.value;
              const nextMode: IcloudApplyMode | null =
                raw === "__global__" ? null : (raw as IcloudApplyMode);
              const nextEffectiveMode: IcloudApplyMode =
                nextMode ??
                (account.config.overrides
                  ? globalConfig.mode
                  : account.config.mode ?? "single");
              const nextPatch: Partial<AccountConfigDraft> = { mode: nextMode };
              if (
                nextMode === "batch" &&
                draft.batchSizeText.trim() === "" &&
                !account.config.overrides
              ) {
                nextPatch.batchSizeText = String(account.config.batchSize ?? 5);
              } else if (nextEffectiveMode !== "batch" && !parsedDraftBatch.valid) {
                const prevBatch = account.config.overrides?.batchSize;
                nextPatch.batchSizeText = prevBatch != null ? String(prevBatch) : "";
              }
              if (
                effectiveDraftMode === "single" &&
                nextMode !== null &&
                nextMode !== "single" &&
                draft.intervalText.trim() === "15"
              ) {
                nextPatch.intervalText = "60";
              }
              changeDraft(nextPatch);
            }}
          >
            <option value="__global__">
              沿用全局（{MODE_LABEL[globalConfig.mode]}）
            </option>
            <option value="single">每次 1 个</option>
            <option value="batch">每轮固定数量</option>
            <option value="until_limit">申请到 iCloud 提示上限</option>
          </select>
        </div>

        {effectiveDraftMode === "batch" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="icloud-batch-size">每轮申请数量</Label>
              {draft.batchSizeText.trim() === "" ? (
                <span className="text-2xs text-muted">沿用全局</span>
              ) : (
                <button
                  type="button"
                  className="text-2xs text-accent hover:underline cursor-pointer"
                  onClick={() => changeDraft({ batchSizeText: "" })}
                >
                  恢复沿用全局
                </button>
              )}
            </div>
            <Input
              id="icloud-batch-size"
              type="number"
              min={1}
              max={5}
              placeholder={`沿用全局（当前：${globalConfig.batchSize} 个）`}
              value={draft.batchSizeText}
              onChange={event => changeDraft({ batchSizeText: event.target.value })}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="icloud-interval">
              {effectiveDraftMode === "single"
                ? "单个申请间隔（分钟）"
                : effectiveDraftMode === "batch"
                ? "轮次间隔（分钟）"
                : "限额后等待（分钟）"}
            </Label>
            {draft.intervalText.trim() === "" ? (
              <span className="text-2xs text-muted">沿用全局</span>
            ) : (
              <button
                type="button"
                className="text-2xs text-accent hover:underline cursor-pointer"
                onClick={() => changeDraft({ intervalText: "" })}
              >
                恢复沿用全局
              </button>
            )}
          </div>
          <Input
            id="icloud-interval"
            type="number"
            min={1}
            max={1440}
            placeholder={`沿用全局（当前：${globalConfig.intervalMinutes} 分钟）`}
            value={draft.intervalText}
            onChange={event => changeDraft({ intervalText: event.target.value })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="icloud-max-emails">单账号邮箱上限</Label>
            {draft.maxEmailCountText.trim() === "" ? (
              <div className="flex items-center gap-2">
                <span className="text-2xs text-muted">沿用全局</span>
                {globalConfig.maxEmailCount != null && (
                  <button
                    type="button"
                    className="text-2xs text-accent hover:underline cursor-pointer"
                    onClick={() => changeDraft({ maxEmailCountText: "0" })}
                  >
                    设为不限制
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="text-2xs text-accent hover:underline cursor-pointer"
                onClick={() => changeDraft({ maxEmailCountText: "" })}
              >
                恢复沿用全局
              </button>
            )}
          </div>
          <Input
            id="icloud-max-emails"
            type="number"
            min={0}
            max={MAX_ICLOUD_EMAIL_CAP}
            placeholder={
              globalConfig.maxEmailCount != null
                ? `沿用全局（当前：${globalConfig.maxEmailCount} 个）`
                : "沿用全局（当前：不限制）"
            }
            value={draft.maxEmailCountText}
            onChange={event => changeDraft({ maxEmailCountText: event.target.value })}
          />
          <p className="text-2xs text-muted">
            {draft.maxEmailCountText.trim() === ""
              ? `留空沿用全局（当前：${
                  globalConfig.maxEmailCount != null
                    ? `${globalConfig.maxEmailCount} 个`
                    : "不限制"
                }）；填正整数单独设置上限${
                  globalConfig.maxEmailCount != null ? "，填 0 可单独设为不限制" : ""
                }。`
              : draft.maxEmailCountText.trim() === "0"
              ? "已单独设为不限制（不沿用全局上限）；清空可恢复沿用全局。"
              : `当前云端已有 ${countCloudEmails(account.emails)} 个邮箱；达到设定数量后自动暂停申请。`}
          </p>
        </div>

        <IcloudProxySelect
          id="icloud-network"
          proxyId={draft.proxyId}
          networkMode={draft.networkMode}
          disabled={
            disabled ||
            accountBusy ||
            loadError ||
            mutating ||
            account.browserOpen
          }
          onChange={(proxyId, networkMode) => changeDraft({ proxyId, networkMode })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="icloud-site">访问站点</Label>
          <select
            id="icloud-site"
            className={`${controlSelectClass} w-full`}
            value={resolveSite(draft.site)}
            disabled={account.browserOpen}
            title={
              account.browserOpen
                ? "请先关闭 iCloud 浏览器，再修改访问站点"
                : undefined
            }
            onChange={event => {
              setSiteTouched(true);
              changeDraft({
                site: event.target.value as IcloudSite,
              });
            }}
          >
            <option value="cn">中国大陆（icloud.com.cn/icloudplus，默认）</option>
            <option value="global">国际版（icloud.com/icloudplus）</option>
          </select>
        </div>
        {account.browserOpen && (
          <p className="rounded-control border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-warn sm:col-span-2">
            专用浏览器当前已打开，如需修改「出口节点」或「访问站点」，请先关闭浏览器。
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="icloud-label">固定标签 *</Label>
          <Input
            id="icloud-label"
            required
            maxLength={100}
            value={draft.label}
            onChange={event => changeDraft({ label: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="icloud-note">固定 iCloud 备注</Label>
          <Input
            id="icloud-note"
            maxLength={1000}
            value={draft.note}
            onChange={event => changeDraft({ note: event.target.value })}
            placeholder="可选，写入新邮箱的云端备注"
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-control border border-subtle bg-sunken px-3.5 py-2.5 sm:col-span-2">
          <Label htmlFor="icloud-enabled" className="cursor-pointer">
            自动申请 · 持续申请
          </Label>
          <Switch
            id="icloud-enabled"
            checked={draft.enabled}
            onCheckedChange={enabled => changeDraft({ enabled })}
          />
        </div>
      </fieldset>
      {draftValidationError && (
        <p role="alert" className="text-xs text-danger">
          {draftValidationError}
        </p>
      )}
      <p className="rounded-control bg-sunken px-3.5 py-2.5 text-xs leading-5 text-muted">
        当前生效策略：
        {effectiveDraftMode === "single"
          ? `每隔 ${effectiveDraftInterval} 分钟申请 1 个。`
          : effectiveDraftMode === "batch"
          ? `每轮连续申请 ${effectiveDraftBatchSize} 个，完成后等待 ${effectiveDraftInterval} 分钟开始下一轮。`
          : `连续逐个申请，直到 iCloud 返回限额；达到限额即结束本轮并自动同步，持续申请保持开启，冷却后继续。至少等待 ${effectiveDraftInterval} 分钟，冷却要求更久时按冷却时间等待。`}
        {effectiveDraftMaxEmails != null
          ? `单账号邮箱上限 ${effectiveDraftMaxEmails} 个（按云端活跃+已停用总数计，临近上限时自动截断本轮数量，达上限后暂停排期，删号回落后自动恢复）。`
          : "单账号邮箱上限不限制。"}
        {effectiveDraftMode !== "until_limit" &&
          "定时申请滚动一小时最多尝试 5 次，服务端限制优先。"}
      </p>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={mutating} onClick={onClose}>
          取消
        </Button>
        <Button
          type="submit"
          disabled={
            disabled ||
            accountBusy ||
            loadError ||
            mutating ||
            !dirty ||
            invalidNewBinding ||
            Boolean(draftValidationError) ||
            !draft.label.trim()
          }
        >
          保存设置
        </Button>
      </DialogFooter>
    </form>
  );
}
