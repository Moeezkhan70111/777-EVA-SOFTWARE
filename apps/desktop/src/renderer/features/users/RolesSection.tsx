import React, { useState } from "react";
import { NAV_PERMISSION_MODULES } from "../../components/layout/Navbar";
import { copy } from "../../config/copy";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { StateView } from "../../components/shared/StateView";
import { PROFILE_ICONS } from "../auth/ProfileIcons";
import { RoleRow } from "./RoleRow";

export const RolesSection = ({
  roles,
  onCreate,
  onUpdate,
  onDelete,
}: {
  roles: Array<{
    code: string;
    name: string;
    description: string | null;
    permissions: string[];
    memberCount: number;
    loginPolicy?: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN";
  }>;
  onCreate: (input: { name: string; description?: string; permissions: string[]; loginPolicy?: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN" }) => Promise<void>;
  onUpdate: (
    code: string,
    input: { name?: string; description?: string; permissions?: string[]; loginPolicy?: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN" },
  ) => Promise<void>;
  onDelete: (code: string) => Promise<void>;
}) => {
  const [editing, setEditing] = useState<
    | { mode: "new" }
    | { mode: "edit"; code: string; name: string; description: string | null; permissions: string[]; loginPolicy?: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN" }
    | null
  >(null);
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [draftLoginPolicy, setDraftLoginPolicy] = useState<"ALWAYS_LOGGED_IN" | "DAILY_LOGIN">("ALWAYS_LOGGED_IN");
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  const openNew = () => {
    setEditing({ mode: "new" });
    setDraftName("");
    setDraftDescription("");
    setDraftPerms([]);
    setDraftLoginPolicy("ALWAYS_LOGGED_IN");
    setSavedOk(false);
  };
  const openEdit = (role: typeof roles[number]) => {
    setEditing({ mode: "edit", code: role.code, name: role.name, description: role.description, permissions: [...role.permissions], loginPolicy: role.loginPolicy });
    setDraftName(role.name);
    setDraftDescription(role.description ?? "");
    setDraftPerms([...role.permissions]);
    setDraftLoginPolicy(role.loginPolicy ?? "ALWAYS_LOGGED_IN");
    setSavedOk(false);
  };
  const submit = async () => {
    if (!draftName.trim()) return;
    setSaving(true);
    try {
      if (editing?.mode === "new") {
        await onCreate({
          name: draftName,
          description: draftDescription || undefined,
          permissions: draftPerms,
          loginPolicy: draftLoginPolicy,
        });
      } else if (editing?.mode === "edit") {
        await onUpdate(editing.code, {
          name: draftName,
          description: draftDescription,
          permissions: draftPerms,
          loginPolicy: draftLoginPolicy,
        });
      }
      setSavedOk(true);
      setTimeout(() => {
        setEditing(null);
        setSavedOk(false);
      }, 600);
    } finally {
      setSaving(false);
    }
  };
  const deleting = roles.find((role) => role.code === deletingCode) ?? null;

  return (
    <section className="prf-panel" aria-labelledby="profile-roles-title">
      <div className="prf-panel-head">
        <div>
          <h2 className="prf-panel-title" id="profile-roles-title">{copy.profilePage.rolesTitle}</h2>
          <p className="prf-panel-intro">{copy.profilePage.rolesIntro}</p>
        </div>
        <button type="button" className="btn btn-primary prf-head-btn" onClick={openNew}>
          <span className="prf-btn-icon">{PROFILE_ICONS.plus}</span>
          {copy.profilePage.createRole}
        </button>
      </div>
      {roles.length === 0 ? (
        <StateView kind="empty" compact title={copy.profilePage.rolesEmpty} />
      ) : (
        <ul className="prf-list">
          {roles.map((role) => (
            <li key={role.code} className="prf-list-item">
              <RoleRow role={role} onEdit={() => openEdit(role)} onDelete={() => setDeletingCode(role.code)} />
            </li>
          ))}
        </ul>
      )}
      {deleting !== null ? (
        <ConfirmDialog
          title={copy.profilePage.deleteTitle(deleting.name)}
          facts={[
            { label: copy.profilePage.deleteFactRole, value: deleting.name },
            { label: copy.profilePage.deleteFactScreens, value: String(deleting.permissions.length) },
          ]}
          explain={copy.profilePage.deleteExplain}
          confirmLabel={copy.profilePage.deleteConfirm}
          tone="danger"
          onConfirm={async () => {
            await onDelete(deleting.code);
            return null;
          }}
          onClose={() => setDeletingCode(null)}
        />
      ) : null}
      {editing && (
        <div
          className="member-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(null);
          }}
        >
          <section className="member-modal" role="dialog" aria-modal="true">
            <div className="member-modal-header">
              <div className="member-modal-identity">
                <div>
                  <h2 id="member-access-title">
                    {editing.mode === "new" ? "Create Role" : "Edit Role"}
                  </h2>
                  <span className="member-modal-role">
                    Reusable access profile
                  </span>
                </div>
                <button
                  type="button"
                  className="member-modal-close"
                  aria-label={copy.common.close}
                  onClick={() => setEditing(null)}
                >
                  ×
                </button>
              </div>
            </div>

            <label className="member-role-field">
              <span>{copy.columns.name}</span>
              <input
                type="text"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                placeholder="e.g. Billing Manager"
              />
            </label>
            <label className="member-role-field">
              <span>Description (optional)</span>
              <input
                type="text"
                value={draftDescription}
                onChange={(event) => setDraftDescription(event.target.value)}
                placeholder="Short summary of this role's purpose"
              />
            </label>

            <div className="member-modal-section-title">Session / Login Policy</div>
            <div
              style={{
                display: "flex",
                gap: 16,
                padding: "8px 12px",
                background: "var(--surface-faint)",
                borderRadius: 8,
                marginBottom: 12,
                border: "1px solid var(--neutral-200)",
              }}
            >
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  cursor: "pointer",
                  fontWeight: 600,
                  color: "var(--neutral-700)",
                }}
              >
                <input
                  type="radio"
                  name="loginPolicy"
                  value="ALWAYS_LOGGED_IN"
                  checked={draftLoginPolicy === "ALWAYS_LOGGED_IN"}
                  onChange={() => setDraftLoginPolicy("ALWAYS_LOGGED_IN")}
                />
                Always Logged In
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  cursor: "pointer",
                  fontWeight: 600,
                  color: "var(--neutral-700)",
                }}
              >
                <input
                  type="radio"
                  name="loginPolicy"
                  value="DAILY_LOGIN"
                  checked={draftLoginPolicy === "DAILY_LOGIN"}
                  onChange={() => setDraftLoginPolicy("DAILY_LOGIN")}
                />
                Daily Login (Requires Daily Sign-in)
              </label>
            </div>

            <div className="member-modal-section-title">Assigned Permissions</div>
            <div
              style={{
                padding: "10px",
                background: "var(--surface-faint)",
                borderRadius: 8,
                display: "grid",
                gridTemplateColumns: "repeat(2, 1fr)",
                gap: "4px 12px",
                marginBottom: 12,
                border: "1px solid var(--neutral-200)",
              }}
            >
              {NAV_PERMISSION_MODULES.flatMap((module) => {
                const items =
                  module.children.length > 0
                    ? (module.children as unknown as Array<[string, string]>)
                    : ([[module.id, module.label]] as Array<[string, string]>);
                return items.map(([id, label]) => (
                  <label
                    key={id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 12,
                      fontWeight: 500,
                      color: "var(--neutral-700)",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={draftPerms.includes(id)}
                      onChange={(event) =>
                        setDraftPerms((curr) =>
                          event.target.checked
                            ? [...curr, id]
                            : curr.filter((p) => p !== id),
                        )
                      }
                    />
                    {label}
                  </label>
                ));
              })}
            </div>

            {savedOk && (
              <div className="auth-success" role="status">
                Saved
              </div>
            )}
            <div className="member-modal-actions">
              <span />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditing(null)}
              >{copy.common.cancel}</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void submit()}
                disabled={!draftName.trim() || saving}
              >
                {saving ? "Saving…" : "Save Role"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
};
