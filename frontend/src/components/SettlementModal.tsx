import { useEffect, useState, type FormEvent } from "react";
import { HandCoins, Info, LoaderCircle } from "lucide-react";
import { api } from "../lib/api";
import { formatINR, paiseToInput, rupeesToPaise, todayISO } from "../lib/format";
import type { PersonBalance, Settlement } from "../lib/types";
import { Modal, ModalHeader } from "./Modal";

interface SettlementModalProps {
  open: boolean;
  onClose: () => void;
  people: PersonBalance[];
  initialPerson?: string;
  onSaved: (settlement: Settlement) => void;
}

export function SettlementModal({
  open,
  onClose,
  people,
  initialPerson,
  onSaved,
}: SettlementModalProps) {
  const payable = people.filter((person) => person.balance_paise > 0);
  const [personName, setPersonName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const preferred =
      payable.find((person) => person.person_name === initialPerson) ?? payable[0];
    setPersonName(preferred?.person_name ?? "");
    setAmount(preferred ? paiseToInput(preferred.balance_paise) : "");
    setDate(todayISO());
    setNote("");
    setSaving(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPerson]);

  const selected = payable.find((person) => person.person_name === personName);

  const handlePersonChange = (name: string) => {
    setPersonName(name);
    const next = payable.find((person) => person.person_name === name);
    if (next) setAmount(paiseToInput(next.balance_paise));
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!selected) {
      setError("Choose who paid you back.");
      return;
    }
    const amountPaise = rupeesToPaise(amount);
    if (amountPaise === null) {
      setError("Enter a valid amount greater than zero.");
      return;
    }
    if (amountPaise > selected.balance_paise) {
      setError(
        `${selected.person_name} only owes ${formatINR(selected.balance_paise)}. Lower the amount or record the full balance.`,
      );
      return;
    }
    if (!date) {
      setError("Choose the date you received the payment.");
      return;
    }

    setSaving(true);
    try {
      const settlement = await api.post<Settlement>("/splits/settlements", {
        person_name: selected.person_name,
        amount_paise: amountPaise,
        date,
        note: note.trim(),
      });
      onSaved(settlement);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the payment.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? () => undefined : onClose} maxWidth="max-w-md">
      <ModalHeader
        icon={<HandCoins size={20} />}
        title="Record a payment"
        subtitle="Settle up without counting it as new spending."
        onClose={onClose}
      />

      {payable.length === 0 ? (
        <div className="px-6 pb-6 text-sm leading-relaxed text-muted sm:px-7">
          Everyone is settled up. There&apos;s nothing outstanding to record right now.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-6 pb-5 sm:px-7">
            <div>
              <label htmlFor="settle-person" className="field-label">
                Who paid you back?
              </label>
              <select
                id="settle-person"
                className="field appearance-none py-2.5 pr-8"
                value={personName}
                onChange={(event) => handlePersonChange(event.target.value)}
                disabled={saving}
              >
                {payable.map((person) => (
                  <option key={person.person_name} value={person.person_name}>
                    {person.person_name} — owes {formatINR(person.balance_paise)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="settle-amount" className="field-label">
                    Amount received
                  </label>
                  {selected && (
                    <button
                      type="button"
                      onClick={() => setAmount(paiseToInput(selected.balance_paise))}
                      className="mb-1.5 text-[11px] font-extrabold text-forest underline-offset-2 hover:underline"
                    >
                      Full {formatINR(selected.balance_paise)}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base font-extrabold text-ink-soft">
                    ₹
                  </span>
                  <input
                    id="settle-amount"
                    type="text"
                    inputMode="decimal"
                    className="field tnum py-2.5 pr-4 pl-9 text-base font-extrabold"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    disabled={saving}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="settle-date" className="field-label">
                  Date received
                </label>
                <input
                  id="settle-date"
                  type="date"
                  className="field py-2.5"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  disabled={saving}
                />
              </div>
            </div>

            <div>
              <label htmlFor="settle-note" className="field-label">
                Note <span className="font-semibold normal-case">(optional)</span>
              </label>
              <input
                id="settle-note"
                type="text"
                className="field py-2.5"
                placeholder="e.g. UPI transfer, paid in cash"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={200}
                disabled={saving}
              />
            </div>

            <div className="flex items-start gap-2.5 rounded-2xl bg-forest-50 px-4 py-3 text-xs leading-relaxed text-forest-500">
              <Info size={15} className="mt-0.5 shrink-0" />
              A payment only updates who owes you. It won&apos;t be added to your income or your spending.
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

          <div className="flex items-center justify-end gap-2 border-t border-line/70 px-6 py-4 sm:px-7">
            <button type="button" onClick={onClose} disabled={saving} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary px-5 py-2.5 text-[13px]">
              {saving && <LoaderCircle size={15} className="animate-spin" />}
              {saving ? "Recording…" : "Record payment"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
