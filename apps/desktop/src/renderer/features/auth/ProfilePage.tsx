import React, { useState } from "react";
import { MemberSection } from "../users/MemberSection";
import { RolesSection } from "../users/RolesSection";
import { MEMBER_STATUS } from "../users/types";
import type { Member } from "../users/types";
import type { AuthUser, MemberAccessChange, MemberAccessReport } from "../../types/desktopApi";
import { TabStrip, type TabStripItem } from "../../components/shared/TabStrip";
import { copy } from "../../config/copy";
import { CloudAccountsSwitchCard } from "./CloudAccountsSwitchCard";
import { CloudRoleCopyCard } from "./CloudRoleCopyCard";
import { ConnectedComputersCard } from "../sync/ConnectedComputersCard";
import { ProfileHero } from "./ProfileHero";
import { PROFILE_ICONS } from "./ProfileIcons";

// THE PROFILE PAGE (redesigned 16 Dec 2026, docs/56). One focus: who is signed in, with Change
// password and Log out (the hero). An administrator also gets three tabs instead of one long scroll
// (Progressive Disclosure, Hick): People first, its badge counting requests still waiting
// (Zeigarnik), then Roles and Computers. Each tab is one card (Common Region).

type ProfileTab = "people" | "roles" | "computers";

type LoginPolicy = "ALWAYS_LOGGED_IN" | "DAILY_LOGIN";

interface ProfilePageProps {
  username: string;
  /** Admins only: the session the switch to cloud accounts leaves them with (docs/41). */
  onSwitchedToCloud?: (user: AuthUser, token: string) => Promise<void>;
  onLogout: () => void;
  onChangePassword: () => void;
  /** Present for an administrator only, with the three handlers below: they are what show the tabs. */
  members?: Member[];
  roleOptions: Array<{ code: string; name: string; permissions: string[] }>;
  roles: Array<{
    code: string;
    name: string;
    description: string | null;
    permissions: string[];
    memberCount: number;
    loginPolicy?: LoginPolicy;
  }>;
  onPermissions?: (id: string, permissions: string[]) => Promise<void>;
  onRevoke?: (id: string) => Promise<string | null>;
  onRestore?: (id: string) => Promise<string | null>;
  onReview: (requestId: string, decision: "APPROVED" | "REJECTED", permissions: string[], roleCode?: string) => Promise<void>;
  onSaveAccess: (userId: string, access: MemberAccessChange) => Promise<MemberAccessReport | null>;
  onCreateRole: (input: { name: string; description?: string; permissions: string[]; loginPolicy?: LoginPolicy }) => Promise<void>;
  onUpdateRole: (code: string, input: { name?: string; description?: string; permissions?: string[]; loginPolicy?: LoginPolicy }) => Promise<void>;
  onDeleteRole: (code: string) => Promise<void>;
}

interface AdminHandlers {
  members: Member[];
  onPermissions: (id: string, permissions: string[]) => Promise<void>;
  onRevoke: (id: string) => Promise<string | null>;
  onRestore: (id: string) => Promise<string | null>;
}

const text = copy.profilePage;

export const ProfilePage = (props: ProfilePageProps) => {
  const { username, onLogout, onChangePassword, members, onPermissions, onRevoke, onRestore } = props;
  const admin: AdminHandlers | null =
    members && onPermissions && onRevoke && onRestore ? { members, onPermissions, onRevoke, onRestore } : null;
  return (
    <div className="page-stack prf-page">
      <ProfileHero username={username} isAdmin={admin !== null} onChangePassword={onChangePassword} onLogout={onLogout} />
      {admin !== null ? <AdminTabs page={props} admin={admin} /> : null}
    </div>
  );
};

const AdminTabs = ({ page, admin }: { page: ProfilePageProps; admin: AdminHandlers }) => {
  const [tab, setTab] = useState<ProfileTab>("people");
  const waiting = admin.members.filter((member) => member.accessStatus === MEMBER_STATUS.PENDING).length;
  const items: TabStripItem<ProfileTab>[] = [
    {
      id: "people",
      label: text.tabPeople,
      icon: PROFILE_ICONS.people,
      badge: String(waiting > 0 ? waiting : admin.members.length),
      badgeTone: waiting > 0 ? "warn" : "neutral",
    },
    { id: "roles", label: text.tabRoles, icon: PROFILE_ICONS.role, badge: String(page.roles.length) },
    { id: "computers", label: text.tabComputers, icon: PROFILE_ICONS.computer },
  ];
  return (
    <>
      <TabStrip items={items} active={tab} onSelect={setTab} label={text.tabsLabel} className="prf-tabs" />
      <div className="card prf-card" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <TabBody tab={tab} page={page} admin={admin} />
      </div>
    </>
  );
};

const TabBody = ({ tab, page, admin }: { tab: ProfileTab; page: ProfilePageProps; admin: AdminHandlers }) => {
  if (tab === "computers") return <ConnectedComputersCard />;
  if (tab === "roles") {
    return (
      <>
        <CloudRoleCopyCard />
        <RolesSection roles={page.roles} onCreate={page.onCreateRole} onUpdate={page.onUpdateRole} onDelete={page.onDeleteRole} />
      </>
    );
  }
  return (
    <>
      <MemberSection
        members={admin.members}
        roleOptions={page.roleOptions}
        onPermissions={admin.onPermissions}
        onRevoke={admin.onRevoke}
        onRestore={admin.onRestore}
        onReview={page.onReview}
        onSaveAccess={page.onSaveAccess}
      />
      {page.onSwitchedToCloud ? <CloudAccountsSwitchCard onSwitched={page.onSwitchedToCloud} /> : null}
    </>
  );
};
