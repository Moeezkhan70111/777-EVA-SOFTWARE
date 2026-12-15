import React, { useEffect, useState } from "react";
import type { AppRoute } from "../../app/routes";
import { copy } from "../../config/copy";
import type { AuthUser } from "../../types/desktopApi";
import { HOME_ROUTE, isStoreOperator } from "../auth/session";
import { isNavItemActive, visibleNavSections, type NavSection, type NavSectionId } from "./navCatalogue";
import { HOME_ICON, SECTION_ICONS } from "./NavIcons";
import { RailLink } from "./RailLink";
import { StoreNav } from "./StoreNav";

// The sidebar's list: Home, then the same cards Home shows, as rows under their section.
// One section is open at a time (owner, 14 Dec 2026: "the navbar looks too messy"): the one
// holding the open page, or the one last clicked. Opening another folds the first away; the rows are plain buttons in the rail (no hover flyouts), which also works
// for touch. A standalone section (Machine Program) is one top-level row, like Home.
//
// A store operator gets a different rail (StoreNav): one row, Store (0.3.9).

interface SidebarNavProps {
  user: AuthUser;
  current: AppRoute;
  onSelect: (route: AppRoute) => void;
  /** Pages this computer does not offer whatever the role: the ledgers, off the Accounts holder. */
  hiddenRoutes?: ReadonlySet<AppRoute>;
}

const Chevron = () => (
  <svg className="chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

interface NavGroupProps {
  section: NavSection;
  open: boolean;
  current: AppRoute;
  onToggle: () => void;
  onSelect: (route: AppRoute) => void;
}

/** A section heading that folds its pages, listed as rows under it. */
const NavGroup: React.FC<NavGroupProps> = ({ section, open, current, onToggle, onSelect }) => {
  const listId = `nav-section-${section.id}`;
  // While the rail is slim its rows are hidden, so the heading carries the mark for the open page.
  const holdsCurrent = section.items.some((entry) => isNavItemActive(entry, current));
  return (
    <div className="nav-group">
      <button
        type="button"
        className={`nav-group-head${open ? " open" : ""}${holdsCurrent ? " has-active" : ""}`}
        aria-expanded={open}
        aria-controls={listId}
        data-tip={section.label}
        onClick={onToggle}
      >
        <span className="nav-top-icon" aria-hidden="true">{SECTION_ICONS[section.id]}</span>
        <span className="nav-top-label">{section.label}</span>
        <Chevron />
      </button>
      {/* Folds the rows away while the rail is slim (theme.css), so opening the rail lets them
          grow in rather than appear all at once. */}
      <div className="nav-group-items-wrap">
        {open && (
          <ul id={listId} className="nav-group-items">
            {section.items.map((item) => {
              const active = isNavItemActive(item, current);
              return (
                <li key={item.route} className={active ? "active" : undefined}>
                  <button
                    type="button"
                    className={`nav-item${active ? " active" : ""}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => onSelect(item.route)}
                  >
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

/** The section that holds the open page, if any. */
const sectionOf = (sections: readonly NavSection[], current: AppRoute): NavSectionId | null =>
  sections.find((section) => section.items.some((entry) => isNavItemActive(entry, current)))?.id ?? null;

export const SidebarNav: React.FC<SidebarNavProps> = ({ user, current, onSelect, hiddenRoutes }) => {
  const sections = visibleNavSections(user, hiddenRoutes);
  const currentSection = sectionOf(sections, current);
  // A role with pages in one section only has nothing to fold: that section starts open.
  const [openId, setOpenId] = useState<NavSectionId | null>(currentSection ?? (sections.length === 1 ? sections[0].id : null));

  // Moving to a page in another section opens that section (and folds the rest).
  useEffect(() => {
    if (currentSection) setOpenId(currentSection);
  }, [currentSection]);

  if (isStoreOperator(user)) {
    return <StoreNav current={current} onSelect={onSelect} />;
  }

  const toggle = (id: NavSectionId) => setOpenId((previous) => (previous === id ? null : id));

  return (
    <div className="navbar-nav" role="navigation" aria-label={copy.nav.railLabel}>
      <RailLink icon={HOME_ICON} label={copy.nav.home} active={current === HOME_ROUTE} onClick={() => onSelect(HOME_ROUTE)} />

      {sections.map((section) => {
        if (section.standalone) {
          const page = section.items[0];
          return (
            <RailLink
              key={section.id}
              icon={SECTION_ICONS[section.id]}
              label={page.label}
              active={isNavItemActive(page, current)}
              onClick={() => onSelect(page.route)}
            />
          );
        }
        return (
          <NavGroup
            key={section.id}
            section={section}
            open={openId === section.id}
            current={current}
            onToggle={() => toggle(section.id)}
            onSelect={onSelect}
          />
        );
      })}
    </div>
  );
};
