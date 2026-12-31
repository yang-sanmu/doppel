import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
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
import type { IcloudAccountState, IcloudSite } from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { notify } from "@/lib/notify";
import {
  IcloudProxySelect,
  controlSelectClass,
  emailRowKey,
  isNodeUnavailable,
  type MutationProps,
} from "./icloud-shared";

// 每个弹窗把输入状态放在只在打开时挂载的内部表单里：关闭即丢弃，重新打开即重置，击键也不会重渲染整页。

export function IcloudAddAccountDialog({
  open,
  onClose,
  onAdded,
  ...mutation
}: MutationProps & {
  open: boolean;
  onClose: () => void;
  onAdded: (accountId: string) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next && !mutation.mutating) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto scroll-slim">
        <DialogHeader>
          <DialogTitle>添加 iCloud 账号</DialogTitle>
          <DialogDescription>
            系统将自动为该账号分配独立的 Chrome Profile 与自动申请策略，互不干扰。
          </DialogDescription>
        </DialogHeader>
        <AddAccountForm onClose={onClose} onAdded={onAdded} {...mutation} />
      </DialogContent>
    </Dialog>
  );
}

function AddAccountForm({
  disabled,
  mutating,
  setMutating,
  onClose,
  onAdded,
}: MutationProps & { onClose: () => void; onAdded: (accountId: string) => void }) {
  const proxies = useKeeperStore(s => s.proxies);
  const addIcloudAccount = useKeeperStore(s => s.addIcloudAccount);
  const [name, setName] = useState("");
  const [site, setSite] = useState<IcloudSite>("cn");
  const [proxyId, setProxyId] = useState<string | null>(null);
  const proxyUnavailable = isNodeUnavailable(proxies, proxyId);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || mutating || disabled || proxyUnavailable) return;
    setMutating(true);
    try {
      const created = await addIcloudAccount(
        trimmed,
        site === "cn" ? undefined : site,
        proxyId ?? undefined
      );
      onClose();
      if (created?.accountId) onAdded(created.accountId);
      notify.success("已添加 iCloud 账号", created?.displayName ?? trimmed);
    } catch (error) {
      notify.error("添加 iCloud 账号失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <form onSubmit={event => void submit(event)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="icloud-add-account-name">账号名称 *</Label>
        <Input
          id="icloud-add-account-name"
          required
          maxLength={100}
          disabled={mutating || disabled}
          placeholder="例如：主号 / 美区备用 Apple ID"
          value={name}
          onChange={event => setName(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="icloud-add-account-site">访问站点</Label>
        <select
          id="icloud-add-account-site"
          className={`${controlSelectClass} w-full`}
          disabled={mutating || disabled}
          value={site}
          onChange={event => setSite(event.target.value as IcloudSite)}
        >
          <option value="cn">中国大陆（icloud.com.cn/icloudplus，默认）</option>
          <option value="global">国际版（icloud.com/icloudplus）</option>
        </select>
        <p className="text-2xs text-muted">
          默认访问中国大陆站点 icloud.com.cn；非国区账号可选择 icloud.com，登录/同步时若域名重定向也会自动校准。
        </p>
      </div>
      <IcloudProxySelect
        id="icloud-add-account-proxy"
        proxyId={proxyId}
        disabled={mutating || disabled}
        onChange={setProxyId}
      />
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={mutating}
          onClick={onClose}
        >
          取消
        </Button>
        <Button
          type="submit"
          disabled={mutating || disabled || !name.trim() || proxyUnavailable}
        >
          {mutating && <Loader2 className="size-3.5 animate-spin" />}
          确认添加
        </Button>
      </DialogFooter>
    </form>
  );
}

export function IcloudRenameAccountDialog({
  account,
  onClose,
  ...mutation
}: MutationProps & { account: IcloudAccountState | null; onClose: () => void }) {
  return (
    <Dialog
      open={account !== null}
      onOpenChange={open => {
        if (!open && !mutation.mutating) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>重命名 iCloud 账号</DialogTitle>
          <DialogDescription>
            修改账号「{account?.displayName}」的显示名称，不影响其浏览器登录态与已同步邮箱。
          </DialogDescription>
        </DialogHeader>
        {account && (
          <RenameAccountForm
            key={account.accountId}
            account={account}
            onClose={onClose}
            {...mutation}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RenameAccountForm({
  account,
  disabled,
  mutating,
  setMutating,
  onClose,
}: MutationProps & { account: IcloudAccountState; onClose: () => void }) {
  const renameIcloudAccount = useKeeperStore(s => s.renameIcloudAccount);
  const [draftName, setDraftName] = useState(account.displayName);
  const trimmed = draftName.trim();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mutating || disabled || !trimmed || trimmed === account.displayName) return;
    setMutating(true);
    try {
      await renameIcloudAccount(account.accountId, trimmed);
      onClose();
      notify.success("已重命名 iCloud 账号", trimmed);
    } catch (error) {
      notify.error("重命名 iCloud 账号失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <form onSubmit={event => void submit(event)} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="icloud-rename-account-name">新账号名称 *</Label>
        <Input
          id="icloud-rename-account-name"
          required
          maxLength={100}
          disabled={mutating || disabled}
          value={draftName}
          onChange={event => setDraftName(event.target.value)}
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={mutating} onClick={onClose}>
          取消
        </Button>
        <Button
          type="submit"
          disabled={mutating || disabled || !trimmed || trimmed === account.displayName}
        >
          {mutating && <Loader2 className="size-3.5 animate-spin" />}
          保存名称
        </Button>
      </DialogFooter>
    </form>
  );
}

export function IcloudRemoveAccountDialog({
  account,
  blocked,
  onClose,
  onRemoved,
  ...mutation
}: MutationProps & {
  account: IcloudAccountState | null;
  /** 账号正在执行任务或浏览器仍打开时为 true。 */
  blocked: boolean;
  onClose: () => void;
  onRemoved: (accountId: string) => void;
}) {
  return (
    <AlertDialog
      open={account !== null}
      onOpenChange={open => {
        if (!open && !mutation.mutating) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>移除 iCloud 账号</AlertDialogTitle>
          <AlertDialogDescription>
            确认移除账号「{account?.displayName}」？将删除该账号在本软件中的本地缓存（含{" "}
            {account?.emails.length ?? 0} 条邮箱记录与策略配置），不会删除 iCloud
            云端已存在的隐藏邮件地址。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {account && (
          <RemoveAccountBody
            key={account.accountId}
            account={account}
            blocked={blocked}
            onClose={onClose}
            onRemoved={onRemoved}
            {...mutation}
          />
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RemoveAccountBody({
  account,
  blocked,
  disabled,
  mutating,
  setMutating,
  onClose,
  onRemoved,
}: MutationProps & {
  account: IcloudAccountState;
  blocked: boolean;
  onClose: () => void;
  onRemoved: (accountId: string) => void;
}) {
  const removeIcloudAccount = useKeeperStore(s => s.removeIcloudAccount);
  const [purgeProfile, setPurgeProfile] = useState(false);

  const submit = async () => {
    if (blocked || mutating || disabled) return;
    setMutating(true);
    try {
      const removedId = account.accountId;
      const removedName = account.displayName;
      await removeIcloudAccount(removedId, purgeProfile);
      onRemoved(removedId);
      onClose();
      notify.success("已移除 iCloud 账号", removedName);
    } catch (error) {
      notify.error("移除 iCloud 账号失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <>
      {blocked && (
        <div
          role="alert"
          className="rounded-control border border-warn bg-warn-soft px-3 py-2 text-xs text-warn"
        >
          该账号当前正在执行任务或浏览器处于打开状态，请等待任务结束并关闭浏览器后再移除。
        </div>
      )}
      <label className="flex items-start gap-2.5 rounded-control border border-subtle bg-sunken px-3 py-2.5 text-xs text-secondary cursor-pointer">
        <Checkbox
          id="icloud-remove-purge-profile"
          checked={purgeProfile}
          disabled={mutating || blocked}
          onCheckedChange={checked => setPurgeProfile(checked === true)}
        />
        <span className="space-y-0.5 leading-5">
          <span className="block font-medium text-primary">
            同时清理磁盘 Chrome Profile 目录（{account.profileRel}）
          </span>
          <span className="block text-muted">
            勾选后将删除浏览器登录态与本地缓存，后续如需使用需重新登录 Apple ID。
          </span>
        </span>
      </label>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={mutating}>取消</AlertDialogCancel>
        <Button
          variant="danger"
          disabled={mutating || disabled || blocked}
          onClick={() => void submit()}
        >
          {mutating && <Loader2 className="size-3.5 animate-spin" />}
          确认移除
        </Button>
      </AlertDialogFooter>
    </>
  );
}

export interface IcloudNoteTarget {
  accountId: string;
  accountDisplayName: string;
  id: string;
  email: string;
  note: string;
}

export function IcloudNoteDialog({
  target,
  onClose,
  onSave,
  ...mutation
}: MutationProps & {
  target: IcloudNoteTarget | null;
  onClose: () => void;
  onSave: (target: IcloudNoteTarget, note: string) => Promise<void>;
}) {
  const accountName = useKeeperStore(s =>
    target ? s.icloud?.accounts.find(acc => acc.accountId === target.accountId)?.displayName : undefined
  );
  return (
    <Dialog
      open={target !== null}
      onOpenChange={open => {
        if (!open && !mutation.mutating) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑本地备注</DialogTitle>
          <DialogDescription>
            {target?.email}
            {target ? ` · ${accountName ?? target.accountDisplayName}` : ""}{" "}
            · 仅保存在本软件中
          </DialogDescription>
        </DialogHeader>
        {target && (
          <NoteForm
            key={emailRowKey(target.accountId, target.id)}
            target={target}
            onClose={onClose}
            onSave={onSave}
            {...mutation}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NoteForm({
  target,
  disabled,
  mutating,
  setMutating,
  onClose,
  onSave,
}: MutationProps & {
  target: IcloudNoteTarget;
  onClose: () => void;
  onSave: (target: IcloudNoteTarget, note: string) => Promise<void>;
}) {
  const [note, setNote] = useState(target.note);

  const submit = async () => {
    if (mutating || disabled) return;
    setMutating(true);
    try {
      await onSave(target, note);
      onClose();
    } catch (error) {
      notify.error("保存本地备注失败", error);
    } finally {
      setMutating(false);
    }
  };

  return (
    <>
      <Textarea
        aria-label="本地备注"
        value={note}
        maxLength={2000}
        disabled={mutating}
        onChange={event => setNote(event.target.value)}
      />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={mutating} onClick={onClose}>
          取消
        </Button>
        <Button disabled={mutating || disabled} onClick={() => void submit()}>
          保存本地备注
        </Button>
      </DialogFooter>
    </>
  );
}

export function IcloudAcknowledgeDialog({
  account,
  onClose,
  disabled,
  mutating,
  setMutating,
}: MutationProps & { account: IcloudAccountState | null; onClose: () => void }) {
  const acknowledgeIcloudAccount = useKeeperStore(s => s.acknowledgeIcloudAccount);
  return (
    <AlertDialog
      open={account !== null}
      onOpenChange={open => {
        if (!open && !mutating) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认已核对创建结果</AlertDialogTitle>
          <AlertDialogDescription>
            {account ? `账号「${account.displayName}」：` : ""}
            请先在 iCloud 中查找待核对地址，或直接点击“同步列表核对”。继续会清除本地待核对标记，允许下一次申请；若此前已开启自动申请，将在设定间隔后恢复调度。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutating}>返回</AlertDialogCancel>
          <Button
            disabled={mutating || disabled}
            onClick={async () => {
              if (!account || mutating || disabled) return;
              setMutating(true);
              try {
                await acknowledgeIcloudAccount(account.accountId);
                onClose();
              } catch (error) {
                notify.error("确认失败", error);
              } finally {
                setMutating(false);
              }
            }}
          >
            已核对，允许继续
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
