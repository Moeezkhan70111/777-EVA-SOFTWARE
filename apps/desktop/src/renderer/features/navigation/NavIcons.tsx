import React from "react";
import type { NavIconId, NavSectionId } from "./navCatalogue";

// Pictures for Home tiles and the sidebar. Decorative only — the label beside each one (or the
// rail's tooltip) is what is read (R18) — so every svg is aria-hidden. One family throughout:
// Lucide's shapes (ISC licence) on a 24px grid, one stroke weight, round caps and joins, drawn in
// currentColor so the tile or rail decides the colour. No icon package: the paths are all we use.

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

// layers
const LAYERS_ICON = <Svg><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" /><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" /><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" /></Svg>;

export const NAV_ICONS: Record<NavIconId, React.ReactNode> = {
  // The Dashboard cards' own badges (owner's designs, 29 Nov 2026).
  // a customer and their coins
  balanceCard: <Svg><circle cx="13" cy="7" r="3.5" /><path d="M8.5 16.5a5.5 5.5 0 0 1 10.5 1.5v1h-6" /><ellipse cx="7" cy="15" rx="4" ry="1.8" /><path d="M3 15v3.5c0 1 1.8 1.8 4 1.8s4-.8 4-1.8V15" /></Svg>,
  // a cart, and a red clock: still waiting
  pendingCard: <Svg><path d="M2.5 3h2.2l2.1 10.2a1.6 1.6 0 0 0 1.6 1.3h6.4" /><path d="M5.4 6.5H19l-.9 4" /><circle cx="9" cy="19.5" r="1.4" /><circle className="nav-accent-alert" cx="17.5" cy="16.5" r="4.5" /><path className="nav-accent-alert" d="M17.5 14.3v2.4l1.6 1" /></Svg>,
  // a cart, and a green +: a new order
  orderCard: <Svg><path d="M2.5 3h2.2l2.1 10.2a1.6 1.6 0 0 0 1.6 1.3h6.4" /><path d="M5.4 6.5H19l-.9 4" /><circle cx="9" cy="19.5" r="1.4" /><circle className="nav-accent-ok nav-accent-fill" cx="17.5" cy="16.5" r="4.5" /><path className="nav-accent-on" d="M17.5 14.3v4.4M15.3 16.5h4.4" /></Svg>,
  // image: a picture (the Pictures page)
  picture: <Svg><rect width="18" height="18" x="3" y="3" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" /></Svg>,
  // a factory
  factoryCard: <Svg><path d="M3 21V11l5 3V11l5 3V11l5 3V4h3v17Z" /><path d="M7 17h2M12 17h2M17 17h1" /></Svg>,
  // layout-dashboard
  dashboard: <Svg><rect width="7" height="9" x="3" y="3" rx="1" /><rect width="7" height="5" x="14" y="3" rx="1" /><rect width="7" height="9" x="14" y="12" rx="1" /><rect width="7" height="5" x="3" y="16" rx="1" /></Svg>,
  // briefcase
  workspace: <Svg><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /><rect width="20" height="14" x="2" y="6" rx="2" /></Svg>,
  // scan-barcode
  scan: <Svg><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M8 7v10M12 7v10M17 7v10" /></Svg>,
  // truck
  dispatch: <Svg><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" /><path d="M15 18H9" /><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" /><circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" /></Svg>,
  // undo-2
  return: <Svg><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></Svg>,
  // warehouse
  store: <Svg><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z" /><path d="M6 18h12M6 14h12" /><rect width="12" height="12" x="6" y="10" /></Svg>,
  // ticket — the gatepass
  voucher: <Svg><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" /><path d="M13 5v2M13 17v2M13 11v2" /></Svg>,
  // package
  stock: <Svg><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /><path d="M12 22V12" /><path d="m3.3 7 7.7 4.73a2 2 0 0 0 2 0L20.7 7" /><path d="m7.5 4.27 9 5.15" /></Svg>,
  // history
  history: <Svg><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></Svg>,
  // calendar-days
  daily: <Svg><path d="M8 2v4M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01" /></Svg>,
  // users
  party: <Svg><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Svg>,
  // footprints — the company makes slippers
  product: <Svg><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" /><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" /><path d="M16 17h4M4 13h4" /></Svg>,
  // qr-code
  qr: <Svg><rect width="5" height="5" x="3" y="3" rx="1" /><rect width="5" height="5" x="16" y="3" rx="1" /><rect width="5" height="5" x="3" y="16" rx="1" /><path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" /></Svg>,
  // banknote
  cash: <Svg><rect width="20" height="12" x="2" y="6" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01M18 12h.01" /></Svg>,
  // book-open-text
  ledger: <Svg><path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" /><path d="M16 12h2M16 8h2M6 12h2M6 8h2" /></Svg>,
  // scale
  balance: <Svg><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" /><path d="M7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" /></Svg>,
  // wallet-cards — salaries: what each employee is paid
  salary: <Svg><circle cx="12" cy="7.5" r="4" /><path d="M4.5 21v-1.5A5.5 5.5 0 0 1 10 14h4a5.5 5.5 0 0 1 5.5 5.5V21Z" /><path d="m12 14.5-1.3 2.6 1.3 2 1.3-2Z" /></Svg>,
  // receipt — a purchase bill
  purchase: <Svg><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11" /></Svg>,
  // settings
  settings: <Svg><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></Svg>,
  // activity
  health: <Svg><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" /></Svg>,
  // scroll-text
  logs: <Svg><path d="M15 12h-5M15 8h-5M19 17V5a2 2 0 0 0-2-2H4" /><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" /></Svg>,
  // factory
  machine: <Svg><path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.77-.42l-4.46 2.84A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.77-.42l-4.46 2.84A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" /><path d="M8 16h.01M12 16h.01M16 16h.01" /></Svg>,
  // layers — uppers, stacked
  upper: LAYERS_ICON,
  // grid-3x3 in a rounded frame: the woven ragzine
  ragzine: <Svg><rect width="18" height="18" x="3" y="3" rx="3" /><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></Svg>,
  // layers-2: a smooth PVC sheet on another
  pvc: <Svg><path d="M13 13.74a2 2 0 0 1-2 0L2.5 8.87a1 1 0 0 1 0-1.74L11 2.26a2 2 0 0 1 2 0l8.5 4.87a1 1 0 0 1 0 1.74z" /><path d="m20 14.29 1.5.85a1 1 0 0 1 0 1.74L13 21.74a2 2 0 0 1-2 0l-8.5-4.87a1 1 0 0 1 0-1.74l1.5-.85" /></Svg>,
  // paintbrush: pasted
  pasting: <Svg><path d="m14.62 9.38 3.9-3.9a2 2 0 0 1 2.83 2.83l-3.9 3.9" /><path d="M9 11.5a3.5 3.5 0 0 1 3.5 3.5c0 1.93-1.57 3.5-3.5 3.5H3.5c1.5-1 2-2.25 2-3.5A3.5 3.5 0 0 1 9 11.5z" /><path d="m11.5 12 3.12-2.62 2.83 2.83L15 15" /></Svg>,
  // pellets, heaped: drawn for Dana in the same line
  dana:<Svg><circle cx="12" cy="5.5" r="2.6" /><circle cx="7.75" cy="12.25" r="2.6" /><circle cx="16.25" cy="12.25" r="2.6" /><circle cx="3.75" cy="19" r="2.6" /><circle cx="12" cy="19" r="2.6" /><circle cx="20.25" cy="19" r="2.6" /></Svg>,
  // clipboard-pen
  order: <Svg><rect width="8" height="4" x="8" y="2" rx="1" /><path d="M10.4 12.6a2 2 0 0 1 3 3L8 21l-4 1 1-4Z" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5.5" /><path d="M4 13.5V6a2 2 0 0 1 2-2h2" /></Svg>,
  // hourglass
  pending: <Svg><path d="M5 22h14M5 2h14" /><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" /><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" /></Svg>,
};

// Sections that need a picture of their own rather than one of their pages'.
// chart-column, clipboard-list, wallet
const OVERVIEW_ICON = <Svg><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9M13 17V5M8 17v-3" /></Svg>;
const MUNSHI_ICON = <Svg><rect width="8" height="4" x="8" y="2" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01" /></Svg>;
const BILLING_ICON = <Svg><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" /></Svg>;

/** The picture beside each section in the sidebar. */
export const SECTION_ICONS: Record<NavSectionId, React.ReactNode> = {
  overview: OVERVIEW_ICON,
  scanning: NAV_ICONS.scan,
  store: NAV_ICONS.store,
  munshi: MUNSHI_ICON,
  gatepass: NAV_ICONS.voucher,
  orders: NAV_ICONS.order,
  machineProgram: NAV_ICONS.machine,
  inventory: NAV_ICONS.stock,
  masters: LAYERS_ICON,
  sales: BILLING_ICON,
  purchases: NAV_ICONS.purchase,
  pictures: NAV_ICONS.picture,
  system: NAV_ICONS.settings,
};

export const HOME_ICON = NAV_ICONS.dashboard;

/** Controls, not destinations: the rail's foot, and a list's search and sort. */
export const RAIL_ICONS = {
  // search
  search: <Svg><circle cx="11" cy="11" r="7.5" /><path d="m20.5 20.5-4.2-4.2" /></Svg>,
  // chevron-up
  chevronUp: <Svg><path d="m18 15-6-6-6 6" /></Svg>,
  // palette
  palette: <Svg><path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" /><circle cx="13.5" cy="6.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" /><circle cx="6.5" cy="12.5" r=".5" fill="currentColor" /><circle cx="8.5" cy="7.5" r=".5" fill="currentColor" /></Svg>,
  // arrow-up-down
  sort: <Svg><path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16" /></Svg>,
  // database-backup
  backup: <Svg><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 12a9 3 0 0 0 5 2.69M21 9.3V5M3 5v14a9 3 0 0 0 6.47 2.88M12 12v4h4" /><path d="M13 20a5 5 0 0 0 9-3 4.5 4.5 0 0 0-4.5-4.5c-1.33 0-2.54.54-3.41 1.41L12 16" /></Svg>,
  // download (the Update button)
  update: <Svg><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></Svg>,
  // pin
  pin: <Svg><path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></Svg>,
  // pin-off
  pinOff: <Svg><path d="M12 17v5M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89" /><path d="m2 2 20 20" /><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11" /></Svg>,
} as const;
