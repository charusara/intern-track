import {
  Check,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip } from "../../components/ui";
import type { EmailRecipient } from "../../lib/types";
import { isValidEmailAddress } from "./emailMergeUtils";

export interface UnifiedRecipientCandidate {
  email: string;
  name: string;
  sourceLabel: string;
  savedId?: number;
  recipientType?: "head" | "intern" | "custom";
}

interface RecipientManagerPanelProps {
  eligibleInterns: {
    id: number;
    name: string;
    email: string;
    batch_id: number | null;
    batch_name: string | null;
  }[];
  savedRecipients: EmailRecipient[];
  sheetContacts: { name: string; email: string }[];
  selectedBatchId: string;
  selectedEmails: string[];
  previewRecipientEmail: string;
  onChangeSelectedEmails: (emails: string[]) => void;
  onSelectPreviewRecipient: (email: string) => void;
  onAddRecipient: (payload: {
    name: string;
    email: string;
    recipient_type: "head" | "intern" | "custom";
  }) => Promise<void>;
  onUpdateRecipient: (
    recipientId: number,
    payload: { name: string; email: string; recipient_type: "head" | "intern" | "custom" }
  ) => Promise<void>;
  onDeleteRecipient: (recipientId: number) => Promise<void>;
  onImportSheetContacts: () => Promise<void>;
  importingFromSheet: boolean;
}

export function RecipientManagerPanel({
  eligibleInterns,
  savedRecipients,
  sheetContacts,
  selectedBatchId,
  selectedEmails,
  previewRecipientEmail,
  onChangeSelectedEmails,
  onSelectPreviewRecipient,
  onAddRecipient,
  onUpdateRecipient,
  onDeleteRecipient,
  onImportSheetContacts,
  importingFromSheet,
}: RecipientManagerPanelProps) {
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addType, setAddType] = useState<"intern" | "head" | "custom">("custom");
  const [adding, setAdding] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editType, setEditType] = useState<"head" | "intern" | "custom">("custom");
  const [savingEdit, setSavingEdit] = useState(false);

  const candidates = useMemo(() => {
    const batchNum = selectedBatchId ? Number(selectedBatchId) : null;
    const map = new Map<string, UnifiedRecipientCandidate>();

    for (const intern of eligibleInterns) {
      if (batchNum !== null && intern.batch_id !== batchNum) continue;
      const email = intern.email.trim().toLowerCase();
      if (!email) continue;
      map.set(email, {
        email,
        name: intern.name,
        sourceLabel: intern.batch_name || "Active intern",
      });
    }

    for (const rec of savedRecipients) {
      if (!rec.is_active) continue;
      const email = rec.email.trim().toLowerCase();
      if (!email) continue;
      const prev = map.get(email);
      map.set(email, {
        email,
        name: rec.name || prev?.name || email,
        sourceLabel: prev ? `${prev.sourceLabel} · Saved` : rec.recipient_type,
        savedId: rec.id,
        recipientType: rec.recipient_type,
      });
    }

    for (const sc of sheetContacts) {
      const email = sc.email.trim().toLowerCase();
      if (!email || map.has(email)) continue;
      map.set(email, {
        email,
        name: sc.name || email,
        sourceLabel: "Excel sheet",
      });
    }

    for (const extra of selectedEmails) {
      const email = extra.trim().toLowerCase();
      if (!email || map.has(email)) continue;
      map.set(email, {
        email,
        name: email,
        sourceLabel: "Manual",
      });
    }

    return Array.from(map.values());
  }, [eligibleInterns, savedRecipients, sheetContacts, selectedBatchId, selectedEmails]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.sourceLabel.toLowerCase().includes(q)
    );
  }, [candidates, search]);

  const selectedSet = useMemo(
    () => new Set(selectedEmails.map((e) => e.trim().toLowerCase())),
    [selectedEmails]
  );

  function toggleEmail(email: string) {
    const norm = email.trim().toLowerCase();
    if (selectedSet.has(norm)) {
      onChangeSelectedEmails(selectedEmails.filter((e) => e.trim().toLowerCase() !== norm));
    } else {
      onChangeSelectedEmails([...selectedEmails, norm]);
    }
  }

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    const cleanEmail = addEmail.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      setLocalError("Enter a valid email address.");
      return;
    }
    setAdding(true);
    try {
      await onAddRecipient({
        name: addName.trim(),
        email: cleanEmail,
        recipient_type: addType,
      });
      if (!selectedSet.has(cleanEmail)) {
        onChangeSelectedEmails([...selectedEmails, cleanEmail]);
      }
      setAddName("");
      setAddEmail("");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Could not add recipient.");
    } finally {
      setAdding(false);
    }
  }

  async function handleSaveEdit(recId: number, oldEmail: string) {
    const cleanEmail = editEmail.trim().toLowerCase();
    if (!isValidEmailAddress(cleanEmail)) {
      setLocalError("Enter a valid email address.");
      return;
    }
    setSavingEdit(true);
    setLocalError(null);
    try {
      await onUpdateRecipient(recId, {
        name: editName.trim(),
        email: cleanEmail,
        recipient_type: editType,
      });
      if (oldEmail !== cleanEmail && selectedSet.has(oldEmail)) {
        onChangeSelectedEmails(
          selectedEmails.map((e) => (e.toLowerCase() === oldEmail ? cleanEmail : e))
        );
      }
      setEditingId(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Failed to update recipient.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteSaved(cand: UnifiedRecipientCandidate) {
    if (!cand.savedId) {
      onChangeSelectedEmails(
        selectedEmails.filter((e) => e.trim().toLowerCase() !== cand.email)
      );
      return;
    }
    const ok = await confirm({
      title: `Remove recipient "${cand.name || cand.email}"?`,
      description: `Removes ${cand.email} from saved recipients and deselects it.`,
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    await onDeleteRecipient(cand.savedId);
    onChangeSelectedEmails(selectedEmails.filter((e) => e.trim().toLowerCase() !== cand.email));
  }

  return (
    <section className="surface-card flex flex-col overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ice-border bg-ice text-sapphire">
            <Users className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">Recipients</h2>
              <Chip kind="count">{selectedEmails.length}</Chip>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {sheetContacts.length > 0 && (
            <button
              type="button"
              disabled={importingFromSheet}
              className="btn-soft !h-control-sm !px-2.5"
              onClick={onImportSheetContacts}
              title="Save and select recipients from open Excel sheet"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {importingFromSheet ? "Syncing..." : `+ Sheet (${sheetContacts.length})`}
            </button>
          )}
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-2.5"
            onClick={() => onChangeSelectedEmails(candidates.map((c) => c.email))}
          >
            Select All
          </button>
          <button
            type="button"
            className="btn-ghost !h-control-sm !px-2"
            onClick={() => onChangeSelectedEmails([])}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3">
        {/* Inline Add Recipient Form */}
        <form
          onSubmit={handleAddSubmit}
          className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5 space-y-2"
        >
          <div className="text-xs font-semibold text-ink">Add Recipient</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              aria-label="New recipient name"
              className="field-input !h-control-sm sm:col-span-4 text-xs"
              placeholder="Name"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
            />
            <input
              aria-label="New recipient email"
              type="email"
              className="field-input !h-control-sm sm:col-span-5 text-xs"
              placeholder="email@example.com *"
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
              required
            />
            <div className="sm:col-span-3">
              <Select
                ariaLabel="New recipient group"
                compact
                searchable={false}
                value={addType}
                onChange={(v) => setAddType(v as "intern" | "head" | "custom")}
                options={[
                  { value: "custom", label: "Custom" },
                  { value: "intern", label: "Intern" },
                  { value: "head", label: "Staff" },
                ]}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            {localError ? (
              <span className="text-xs text-danger-ink">{localError}</span>
            ) : (
              <span className="text-[11px] text-ink-muted">Added recipients are selected automatically</span>
            )}
            <button type="submit" disabled={adding} className="btn-primary-gradient !h-control-sm !px-3">
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Adding..." : "Add"}
            </button>
          </div>
        </form>

        {/* Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            aria-label="Search recipients"
            className="field-input !h-control-sm pl-8 text-xs"
            placeholder="Search recipients by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Selectable Recipient List */}
        <div className="scroll-thin max-h-72 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-surface">
          {filteredCandidates.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-muted">
              No matching recipients. Add a recipient above or sync contacts from Excel.
            </p>
          ) : (
            filteredCandidates.map((cand) => {
              const checked = selectedSet.has(cand.email);
              const isEditing = cand.savedId !== undefined && editingId === cand.savedId;
              const isPreviewing = previewRecipientEmail.toLowerCase() === cand.email;

              if (isEditing && cand.savedId !== undefined) {
                return (
                  <div key={cand.email} className="space-y-2 bg-ice/40 p-2.5 text-xs">
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      <input
                        aria-label="Edit recipient name"
                        className="field-input !h-control-sm text-xs"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Name"
                      />
                      <input
                        aria-label="Edit recipient email"
                        type="email"
                        className="field-input !h-control-sm text-xs"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="Email"
                      />
                      <Select
                        ariaLabel="Edit recipient group"
                        compact
                        searchable={false}
                        value={editType}
                        onChange={(v) => setEditType(v as "head" | "intern" | "custom")}
                        options={[
                          { value: "custom", label: "Custom" },
                          { value: "intern", label: "Intern" },
                          { value: "head", label: "Staff" },
                        ]}
                      />
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        className="btn-ghost !h-control-sm !px-2.5"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        className="btn-primary-gradient !h-control-sm !px-3"
                        onClick={() => handleSaveEdit(cand.savedId!, cand.email)}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={cand.email}
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition ${
                    checked ? "bg-ice/50" : "hover:bg-surface-subtle"
                  }`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEmail(cand.email)}
                      className="h-4 w-4 rounded border-border-strong accent-sapphire"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-ink">{cand.name}</span>
                        <span className="shrink-0 rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          {cand.sourceLabel}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-ink-muted" title={cand.email}>
                        {cand.email}
                      </div>
                    </div>
                  </label>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title="Preview email for this recipient"
                      aria-label={`Preview email for ${cand.name}`}
                      onClick={() => onSelectPreviewRecipient(cand.email)}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                        isPreviewing
                          ? "bg-sapphire text-white"
                          : "text-ink-muted hover:bg-ice hover:text-sapphire"
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    {cand.savedId !== undefined && (
                      <>
                        <button
                          type="button"
                          title="Edit recipient"
                          aria-label={`Edit ${cand.email}`}
                          onClick={() => {
                            setEditingId(cand.savedId!);
                            setEditName(cand.name === cand.email ? "" : cand.name);
                            setEditEmail(cand.email);
                            setEditType(cand.recipientType || "custom");
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-ice hover:text-sapphire"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Remove recipient"
                          aria-label={`Delete ${cand.email}`}
                          onClick={() => handleDeleteSaved(cand)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-danger-soft hover:text-danger-ink"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {cand.savedId === undefined && checked && (
                      <button
                        type="button"
                        title="Deselect recipient"
                        aria-label={`Deselect ${cand.email}`}
                        onClick={() => toggleEmail(cand.email)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-ice hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Selected Recipients Verification Summary */}
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold text-ink">Will Receive This Email</span>
            <StatusBadge
              label={`${selectedEmails.length} selected`}
              variant={selectedEmails.length > 0 ? "active" : "warning"}
            />
          </div>
          {selectedEmails.length === 0 ? (
            <p className="text-[11px] text-ink-muted">
              Select at least one recipient above before sending.
            </p>
          ) : (
            <div className="scroll-thin flex max-h-20 flex-wrap gap-1 overflow-y-auto">
              {selectedEmails.map((em) => (
                <span
                  key={em}
                  className="inline-flex items-center gap-1 rounded-md border border-ice-border bg-surface px-2 py-0.5 text-[11px] text-ink"
                >
                  <span className="max-w-36 truncate">{em}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${em} from selection`}
                    onClick={() => toggleEmail(em)}
                    className="rounded text-ink-muted hover:text-danger-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
