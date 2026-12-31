import { useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import type { IcloudAccountState, IcloudApplyMode, IcloudGlobalConfig } from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { notify } from "@/lib/notify";
import {
  MAX_ICLOUD_EMAIL_CAP,
  controlSelectClass,
  globalConfigToDraft,
  hasAccountStrategyOverrides,
  parseOptionalIntInRange,
  type GlobalConfigDraft,
  type MutationProps,
} from "./icloud-shared";

interface IcloudGlobalConfigDialogProps extends MutationProps {
  open: boolean;
  globalConfig: IcloudGlobalConfig;
  accounts: readonly IcloudAccountState[];
  loadError: boolean;
  onClose: () => void;
}

/** 全局申请配置弹窗，含“应用到全部账号”的二次确认。草稿状态保存在内部表单里。 */
export function IcloudGlobalConfigDialog({ open, onClose, ...props }: IcloudGlobalConfigDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next && !props.mutating) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto scroll-slim">
        <IcloudGlobalConfigForm onClose={onClose} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function IcloudGlobalConfigForm({
  globalConfig,
  accounts,
  loadError,
  disabled,
  mutating,
  setMutating,
  onClose,
}: Omit<IcloudGlobalConfigDialogProps, "open">) {
  const saveIcloudGlobalConfig = useKeeperStore(s => s.saveIcloudGlobalConfig);
  const [globalDraft, setGlobalDraft] = useState<GlobalConfigDraft>(() =>
    globalConfigToDraft(globalConfig)
  );
  const [globalDirty, setGlobalDirty] = useState(false);
  const [applyAllConfirmOpen, setApplyAllConfirmOpen] = useState(false);
  const customOverrideAccountCount = useMemo(
    () => accounts.filter(acc => hasAccountStrategyOverrides(acc.config)).length,
    [accounts]
  );

  useEffect(() => {
    if (!globalDirty) setGlobalDraft(globalConfigToDraft(globalConfig));
  }, [globalConfig, globalDirty]);

  const changeGlobalDraft = (patch: Partial<GlobalConfigDraft>) => {
    setGlobalDraft(current => ({ ...current, ...patch }));
    setGlobalDirty(true);
  };

  const parsedGlobalBatch = parseOptionalIntInRange(globalDraft.batchSizeText, 1, 5);
  const parsedGlobalInterval = parseOptionalIntInRange(globalDraft.intervalText, 1, 1440);
  const parsedGlobalMaxEmails = parseOptionalIntInRange(
    globalDraft.maxEmailCountText,
    1,
    MAX_ICLOUD_EMAIL_CAP
  );
  const globalValidationError =
    globalDraft.mode === "batch" &&
    (!parsedGlobalBatch.valid || parsedGlobalBatch.value == null)
      ? "每轮申请数量需为 1 到 5 的整数"
      : !parsedGlobalInterval.valid || parsedGlobalInterval.value == null
      ? "申请间隔需为 1 到 1440 的整数（分钟）"
      : !parsedGlobalMaxEmails.valid
      ? `单账号邮箱上限需为 1 到 ${MAX_ICLOUD_EMAIL_CAP} 的整数，留空表示不限制`
      : "";

  const buildValidatedGlobalConfig = (): IcloudGlobalConfig | null => {
    if (globalValidationError || parsedGlobalInterval.value == null) return null;
    const batchSize =
      globalDraft.mode === "batch"
        ? parsedGlobalBatch.value ?? globalConfig.batchSize ?? 5
        : parsedGlobalBatch.valid && parsedGlobalBatch.value != null
        ? parsedGlobalBatch.value
        : globalConfig.batchSize || 5;
    return {
      mode: globalDraft.mode,
      batchSize,
      intervalMinutes: parsedGlobalInterval.value,
      maxEmailCount: parsedGlobalMaxEmails.value,
    };
  };

  const saveGlobalConfig = async (applyToAllAccounts: boolean) => {
    const validated = buildValidatedGlobalConfig();
    if (!validated || mutating || disabled) return;
    setMutating(true);
    try {
      await saveIcloudGlobalConfig(validated, { applyToAllAccounts });
      setApplyAllConfirmOpen(false);
      onClose();
      notify.success(
        applyToAllAccounts ? "全局配置已保存并应用到全部账号" : "全局申请配置已保存"
      );
    } catch (error) {
      if (applyToAllAccounts) setApplyAllConfirmOpen(false);
      notify.error("保存全局配置失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>全局申请配置</DialogTitle>
        <DialogDescription>
          统一配置默认申请模式、每轮申请数量、间隔与单账号邮箱上限。新增账号默认沿用此配置，各账号也可在「申请设置」中单独覆盖。
        </DialogDescription>
      </DialogHeader>
      <form
        noValidate
        onSubmit={event => {
          event.preventDefault();
          void saveGlobalConfig(false);
        }}
        className="space-y-4"
      >
        <fieldset disabled={disabled || loadError || mutating} className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="icloud-global-mode">默认申请模式</Label>
            <select
              id="icloud-global-mode"
              className={`${controlSelectClass} w-full`}
              value={globalDraft.mode}
              onChange={event => {
                const nextMode = event.target.value as IcloudApplyMode;
                changeGlobalDraft({
                  mode: nextMode,
                  ...(nextMode === "batch" && !globalDraft.batchSizeText.trim()
                    ? { batchSizeText: String(globalConfig.batchSize || 5) }
                    : nextMode !== "batch" &&
                      (!parsedGlobalBatch.valid || parsedGlobalBatch.value == null)
                    ? { batchSizeText: String(globalConfig.batchSize || 5) }
                    : {}),
                  ...(globalDraft.mode === "single" &&
                  nextMode !== "single" &&
                  globalDraft.intervalText.trim() === "15"
                    ? { intervalText: "60" }
                    : {}),
                });
              }}
            >
              <option value="single">每次 1 个</option>
              <option value="batch">每轮固定数量</option>
              <option value="until_limit">申请到 iCloud 提示上限</option>
            </select>
          </div>

          {globalDraft.mode === "batch" && (
            <div className="space-y-1.5">
              <Label htmlFor="icloud-global-batch-size">默认每轮申请数量</Label>
              <Input
                id="icloud-global-batch-size"
                type="number"
                min={1}
                max={5}
                required
                value={globalDraft.batchSizeText}
                onChange={event => changeGlobalDraft({ batchSizeText: event.target.value })}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="icloud-global-interval">
              {globalDraft.mode === "single"
                ? "默认单个申请间隔（分钟）"
                : globalDraft.mode === "batch"
                ? "默认轮次间隔（分钟）"
                : "默认限额后等待（分钟）"}
            </Label>
            <Input
              id="icloud-global-interval"
              type="number"
              min={1}
              max={1440}
              required
              value={globalDraft.intervalText}
              onChange={event => changeGlobalDraft({ intervalText: event.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="icloud-global-max-emails">默认单账号邮箱上限</Label>
            <Input
              id="icloud-global-max-emails"
              type="number"
              min={1}
              max={MAX_ICLOUD_EMAIL_CAP}
              placeholder="留空表示不限制（例如 750）"
              value={globalDraft.maxEmailCountText}
              onChange={event => changeGlobalDraft({ maxEmailCountText: event.target.value })}
            />
            <p className="text-2xs text-muted">
              按每个账号云端现存邮箱（活跃 + 已停用）计算；到达上限即停止本轮并暂停自动排期，删除邮箱回落后自动恢复。
            </p>
          </div>
        </fieldset>

        {globalValidationError && (
          <p role="alert" className="text-xs text-danger">
            {globalValidationError}
          </p>
        )}

        <div className="rounded-control border border-subtle bg-sunken px-3.5 py-2.5 text-xs leading-5 text-secondary">
          {accounts.length > 0 ? (
            <>
              <p>
                当前共{" "}
                <strong className="font-medium text-primary tabular">{accounts.length}</strong>{" "}
                个账号：
                <span className="tabular">
                  {accounts.length - customOverrideAccountCount} 个完全沿用全局
                </span>
                ，
                <span className="tabular">{customOverrideAccountCount} 个存在单独策略设置</span>
                。
              </p>
              <p className="mt-1 text-2xs text-muted">
                “保存全局配置”仅影响未单独设置的字段；如需让所有已有账号统一切换为沿用全局，请点击左下角“保存并应用到全部账号”。
              </p>
            </>
          ) : (
            <p>尚未添加账号；保存后，后续新增的账号将默认沿用此全局配置。</p>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          {accounts.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled || loadError || mutating || Boolean(globalValidationError)}
              onClick={() => setApplyAllConfirmOpen(true)}
            >
              <RotateCcw className="size-3.5" />
              保存并应用到全部账号
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={mutating}
              onClick={onClose}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={
                disabled ||
                loadError ||
                mutating ||
                !globalDirty ||
                Boolean(globalValidationError)
              }
            >
              保存全局配置
            </Button>
          </div>
        </DialogFooter>
      </form>

      {/* 一键将全部账号重置为沿用全局的二次确认弹窗 */}
      <AlertDialog
        open={applyAllConfirmOpen}
        onOpenChange={open => {
          if (!mutating) setApplyAllConfirmOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>保存并应用到全部账号</AlertDialogTitle>
            <AlertDialogDescription>
              确认保存当前全局配置，并将全部 {accounts.length}{" "}
              个账号的申请模式、每轮申请数量、间隔和单账号邮箱上限重置为「沿用全局」？各账号的持续申请开关、固定标签、备注、出口节点与访问站点将保持不变。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutating}>取消</AlertDialogCancel>
            <Button
              disabled={disabled || mutating || Boolean(globalValidationError)}
              onClick={() => void saveGlobalConfig(true)}
            >
              {mutating && <Loader2 className="size-3.5 animate-spin" />}
              确认应用到全部账号
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
