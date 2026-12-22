import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Plus, Trash2, UserRound, UsersRound, X } from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatINR, paiseToInput, rupeesToPaise } from "../lib/format";
import type { Balances, Split } from "../lib/types";
import { Modal, ModalHeader } from "./Modal";

export interface SplitTarget {
  transactionId: number;
  splitId?: number;
  merchant: string;
  amountPaise: number;
  date: string;
  note?: string;
  friendShares?: { member_name: string; share_paise: number }[];
}

interface SplitDialogProps {
  open: boolean;
  target: SplitTarget | null;
  onClose: () => void;
  onSaved: (split: Split) => void;
  onDeleted?: () => void;
}

interface FriendEntry {
  key: number;
  name: string;
  amount: string;
}

function baseEqualShare(totalPaise: number, friendCount: number): number {
  if (friendCount <= 0) return 0;
  return Math.floor(totalPaise / (friendCount + 1));
}

export function SplitDialog({ open, target, onClose, onSaved, onDeleted }: SplitDialogProps) {
  const isEdit = Boolean(target?.splitId);
  const [mode, setMode] = useState<"equal" | "custom">("equal");
  const [entries, setEntries] = useState<FriendEntry[]>([]);
  const [note, setNote] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextKey = useRef(1);
  const entryKey = () => {
    const key = nextKey.current;
    nextKey.current += 1;
    return key;
  };

  useEffect(() => {
    if (!open || !target) return;
    setMode(isEdit ? "custom" : "equal");
    setNote(target.note ?? "");
    setSaving(false);
    setDeleting(false);
    setConfirmDelete(false);
    setError(null);
    if (isEdit && target.friendShares) {
      setEntries(
        target.friendShares.map((share) => ({
          key: entryKey(),
          name: share.member_name,
          amount: paiseToInput(share.share_paise),
        })),
      );
    } else {
      setEntries([{ key: entryKey(), name: "", amount: "" }]);
    }
    let cancelled = false;
    api
      .get<Balances>("/splits/balances")
      .then((balances) => {
        if (!cancelled) {
          setSuggestions(
            balances.people.filter((person) => person.balance_paise > 0).map((p) => p.person_name),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.splitId, target?.transactionId]);

  if (!target) return null;

  const totalPaise = target.amountPaise;
  const equalShare = baseEqualShare(totalPaise, entries.length);
  const equalYourShare = entries.length > 0 ? totalPaise - equalShare * entries.length : totalPaise;

  const parsedAmounts = entries.map((entry) => rupeesToPaise(entry.amount));
  const customOthers = parsedAmounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const customYourShare = totalPaise - customOthers;

  const shownFriendsOwe = mode === "equal" ? equalShare * entries.length : Math.max(customOthers, 0);
  const shownYourShare = mode === "equal" ? equalYourShare : customYourShare;

  const existingNames = new Set(entries.map((entry) => entry.name.trim().toLowerCase()).filter(Boolean));
  const availableSuggestions = suggestions.filter((name) => !existingNames.has(name.toLowerCase()));

  const updateEntry = (key: number, patch: Partial<FriendEntry>) => {
    setEntries((current) => current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
    setError(null);
  };

  const addEntry = () => {
    setEntries((current) => [...current, { key: entryKey(), name: "", amount: "" }]);
    setError(null);
  };

  const removeEntry = (key: number) => {
    setEntries((current) => current.filter((entry) => entry.key !== key));
    setError(null);
  };

  const addSuggestion = (name: string) => {
    setEntries((current) => {
      const emptyIndex = current.findIndex((entry) => !entry.name.trim());
      if (emptyIndex >= 0) {
        return current.map((entry, index) => (index === emptyIndex ? { ...entry, name } : entry));
      }
      return [...current, { key: entryKey(), name, amount: "" }];
    });
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);
    if (entries.length === 0) {
      setError("Add at least one friend to split this bill with.");
      return;
    }
    const names = entries.map((entry) => entry.name.trim());
    if (names.some((name) => !name)) {
      setError("Give every friend a name, or remove the empty row.");
      return;
    }
    const lowerNames = names.map((name) => name.toLowerCase());
    if (new Set(lowerNames).size !== lowerNames.length) {
      setError("Each friend should appear only once.");
      return;
    }
    if (lowerNames.some((name) => ["me", "you", "myself", "self"].includes(name))) {
      setError("Add only your friends — your own share is calculated automatically.");
      return;
    }

    let shares: { member_name: string; share_paise: number }[];
    if (mode === "equal") {
      if (equalShare <= 0) {
        setError("This bill is too small to split equally. Switch to exact amounts instead.");
        return;
      }
      shares = names.map((name) => ({ member_name: name, share_paise: equalShare }));
    } else {
      const invalidIndex = parsedAmounts.findIndex((value) => value === null);
      if (invalidIndex >= 0) {
        setError(`Enter a valid amount for ${names[invalidIndex]}.`);
        return;
      }
      const amounts = parsedAmounts as number[];
      const othersSum = amounts.reduce((sum, value) => sum + value, 0);
      if (othersSum > totalPaise) {
        setError("Friends' shares add up to more than the bill. Lower them a little.");
        return;
      }
      if (othersSum === totalPaise) {
        setError("Friends' shares cover the whole bill — leave a share for yourself too.");
        return;
      }
      shares = names.map((name, index) => ({ member_name: name, share_paise: amounts[index] }));
    }

    setSaving(true);
    try {
      let saved: Split;
      if (target.splitId) {
        saved = await api.patch<Split>(`/splits/${target.splitId}`, {
          note: note.trim(),
          shares,
        });
      } else {
        saved = await api.post<Split>("/splits", {
          transaction_id: target.transactionId,
          note: note.trim(),
          shares,
        });
      }
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the split.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!target.splitId) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await api.delete(`/splits/${target.splitId}`);
      onDeleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the split.");
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const busy = saving || deleting;
  const overBy = mode === "custom" && customOthers > totalPaise ? customOthers - totalPaise : 0;

  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} maxWidth="max-w-xl">
      <ModalHeader
        icon={<UsersRound size={20} />}
        tone="forest"
        title={isEdit ? "Edit split" : "Split this bill"}
        subtitle={`${target.merchant} · ${formatDate(target.date)} · ${formatINR(totalPaise)}`}
        onClose={onClose}
      />

      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 pb-5 sm:px-7">
        <div>
          <span className="field-label">How should it be split?</span>
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-ink/[0.045] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("equal");
                setError(null);
              }}
              disabled={busy}
              className={`rounded-xl py-2.5 text-sm font-bold transition-all ${
                mode === "equal" ? "bg-paper text-ink shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              Split equally
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("custom");
                setError(null);
              }}
              disabled={busy}
              className={`rounded-xl py-2.5 text-sm font-bold transition-all ${
                mode === "custom" ? "bg-paper text-ink shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              Exact amounts
            </button>
          </div>
        </div>

        {availableSuggestions.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-bold text-ink-soft">Split again with</p>
            <div className="flex flex-wrap gap-2">
              {availableSuggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => addSuggestion(name)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-bold text-ink-soft transition-colors hover:border-forest/25 hover:bg-forest-50 hover:text-forest disabled:opacity-50"
                >
                  <Plus size={13} />
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="field-label mb-0">Friends chipping in</span>
            <span className="text-[11px] font-semibold text-muted">Your share is calculated automatically</span>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-canvas/50 px-4 py-5 text-center text-sm text-muted">
              No friends added yet. Add someone to split this bill.
            </div>
          ) : (
            <div className="space-y-2.5">
              {entries.map((entry, index) => (
                <div key={entry.key} className="flex items-center gap-2">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest">
                    <UserRound size={17} />
                  </span>
                  <input
                    type="text"
                    aria-label={`Friend ${index + 1} name`}
                    className="field min-w-0 flex-1 py-2.5"
                    placeholder={`Friend ${index + 1}`}
                    value={entry.name}
                    onChange={(event) => updateEntry(entry.key, { name: event.target.value })}
                    maxLength={80}
                    disabled={busy}
                  />
                  {mode === "equal" ? (
                    <span className="tnum w-[92px] shrink-0 text-right text-sm font-extrabold text-ink-soft">
                      {entries.length > 0 && equalShare > 0 ? formatINR(equalShare) : "—"}
                    </span>
                  ) : (
                    <div className="relative w-[112px] shrink-0 sm:w-[128px]">
                      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-bold text-muted">
                        ₹
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${entry.name || `Friend ${index + 1}`} share in rupees`}
                        className="field tnum py-2.5 pr-3 pl-7 text-right text-sm font-bold"
                        placeholder="0"
                        value={entry.amount}
                        onChange={(event) => updateEntry(entry.key, { amount: event.target.value })}
                        disabled={busy}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => removeEntry(entry.key)}
                    disabled={busy}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-coral-soft hover:text-coral disabled:opacity-40"
                    aria-label={`Remove ${entry.name || `friend ${index + 1}`}`}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={addEntry}
            disabled={busy || entries.length >= 20}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-extrabold text-forest transition-colors hover:bg-forest-50 disabled:opacity-40"
          >
            <Plus size={14} />
            Add a friend
          </button>
        </div>

        <div className="rounded-2xl border border-line/70 bg-canvas/70 p-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="eyebrow text-muted">Total bill</p>
              <p className="tnum mt-1.5 text-base font-extrabold tracking-tight text-ink sm:text-lg">
                {formatINR(totalPaise)}
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted">Friends owe</p>
              <p className="tnum mt-1.5 text-base font-extrabold tracking-tight text-forest sm:text-lg">
                {formatINR(shownFriendsOwe)}
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted">Your share</p>
              <p
                className={`tnum mt-1.5 text-base font-extrabold tracking-tight sm:text-lg ${
                  shownYourShare <= 0 ? "text-coral" : "text-ink"
                }`}
              >
                {formatINR(Math.max(shownYourShare, 0))}
              </p>
            </div>
          </div>
          {mode === "equal" && entries.length > 0 && equalShare > 0 && (
            <p className="mt-3 border-t border-line/70 pt-3 text-[11px] leading-relaxed font-semibold text-muted">
              {entries.length + 1} people, {formatINR(equalShare)} each. Any paise remainder goes on your share.
            </p>
          )}
          {overBy > 0 && (
            <p className="mt-3 border-t border-line/70 pt-3 text-xs font-bold text-coral">
              Friends&apos; shares exceed the bill by {formatINR(overBy)}.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="split-note" className="field-label">
            What was it for? <span className="font-semibold normal-case">(optional)</span>
          </label>
          <input
            id="split-note"
            type="text"
            className="field py-2.5"
            placeholder="e.g. Sunday dinner, Goa flights"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
            disabled={busy}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26]"
          >
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 px-6 py-4 sm:px-7">
        {isEdit ? (
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
              confirmDelete
                ? "bg-coral-soft text-[#a6432c] hover:bg-[#fbdcd3]"
                : "text-coral hover:bg-coral-soft"
            }`}
          >
            {deleting ? <LoaderCircle size={14} className="animate-spin" /> : <Trash2 size={14} />}
            {deleting ? "Removing…" : confirmDelete ? "Tap again to remove split" : "Remove split"}
          </button>
        ) : (
          <span className="hidden text-[11px] font-semibold text-muted sm:block">
            No payments are processed — just who owes whom.
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              disabled={busy}
              className="btn-ghost px-3 py-2 text-xs"
            >
              Keep it
            </button>
          )}
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={busy}
            className="btn-primary px-5 py-2.5 text-[13px]"
          >
            {saving && <LoaderCircle size={15} className="animate-spin" />}
            {saving ? "Saving…" : isEdit ? "Save split" : "Create split"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
