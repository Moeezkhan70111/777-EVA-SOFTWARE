import React, { useCallback, useMemo, useRef, useState } from "react";
import { ACCESS_STATUS, GATEPASS_STATUS, PERMISSION, RAW_MATERIAL_KIND, SITE, STOCK_KIND, USER_ROLE } from "@erp/domain";
import { Navbar } from "../components/layout/Navbar";
import { NotificationCenter } from "../components/layout/NotificationCenter";
import { useNumberRangeWarning } from "../hooks/useNumberRangeWarning";
import { useClockWarning } from "../hooks/useClockWarning";
import { useTimezoneWarning } from "../hooks/useTimezoneWarning";
import { DashboardPage } from "../pages/DashboardPage";
import { StockPage } from "../pages/StockPage";
import { KindStockPage } from "../features/kindStock/KindStockPage";
import { CartonStockPage } from "../features/cartonStock/CartonStockPage";
import { StockAdjustmentPage } from "../features/stockAdjustment/StockAdjustmentPage";
import { StockTransferPage } from "../features/stockTransfer/StockTransferPage";
import { CashCustomerBillingPage } from "../pages/CashCustomerBillingPage";
import { CashBillListPage } from "../features/showroomBill/CashBillListPage";
import { UpperStockPage } from "../features/upperStock/UpperStockPage";
import { StockSplitView } from "../features/stockSplit/StockSplitView";
import { NAV_ICONS } from "../features/navigation/NavIcons";
import { RawMaterialInputPage } from "../pages/RawMaterialInputPage";
import { RawMaterialOutputPage } from "../pages/RawMaterialOutputPage";
import { RawMaterialWorkspace } from "../features/rawMaterial/RawMaterialWorkspace";
import { MachineProgramPage } from "../features/machineProgram/MachineProgramPage";
import { ProductionHistoryPage } from "../pages/ProductionHistoryPage";
import { HistoryPage } from "../pages/HistoryPage";
import { LiveProductionPage } from "../pages/LiveProductionPage";
// The scan-based day report, under its own name since Daily Production shows the Manual Production day (docs/48).
import { DailyProductionPage as ScanProductionPage } from "../pages/DailyProductionPage";
import { DailyProductionPage } from "../features/productionDay/DailyProductionPage";
import { ManualProductionPage } from "../features/manualProduction/ManualProductionPage";
import { DailyDispatchPage } from "../pages/DailyDispatchPage";
import { LiveDispatchPage } from "../pages/LiveDispatchPage";
import { DispatchHistoryPage } from "../pages/DispatchHistoryPage";
import { LiveReturnPage } from "../pages/LiveReturnPage";
import { ReturnHistoryPage } from "../pages/ReturnHistoryPage";
import { StorePage } from "../features/store/page/StorePage";
import { AccessRequestList, pendingRequestCount } from "../components/layout/AccessRequestList";
import { PageHeader } from "../components/layout/PageHeader";
import { PAGE_TITLES } from "./pageTitles";
import { pageIdentityOf } from "../features/navigation/pageIdentity";
import { HeaderActions } from "../components/layout/HeaderActions";
import { STORE_MODE_ROUTE, isStoreRoute, storeModeOfRoute, type StoreMode } from "../features/store/page/storeTabs";
import { StoreWorkspacePage } from "../features/store/StoreWorkspacePage";
import { StoreScanningPage } from "../pages/StoreScanningPage";
import { StoreMoveOutPage } from "../pages/StoreMoveOutPage";
import { GatepassPage } from "../pages/GatepassPage";
import { GatepassListPage } from "../pages/GatepassListPage";
import { GatepassScanPage } from "../features/gatepass/GatepassScanPage";
import { OrderEntryPage } from "../features/orders/OrderEntryPage";
import { PendingOrdersPage } from "../features/orders/PendingOrdersPage";
import { QrJourneyPage } from "../pages/QrJourneyPage";
import { PartyListPage } from "../pages/PartyListPage";
import { PartyFormPage } from "../pages/PartyFormPage";
import { CustomerLedgerPage } from "../pages/CustomerLedgerPage";
import { PartyParchaPage } from "../pages/PartyParchaPage";
import { CustomerBalancePage } from "../pages/CustomerBalancePage";
import { ProductListPage } from "../pages/ProductListPage";
import { ProductFormPage } from "../pages/ProductFormPage";
import { QrGeneratorWorkspace } from "../features/qrGenerator/QrGeneratorWorkspace";
import { QrManagementPage } from "../pages/QrManagementPage";
import { ProductListsPage } from "../pages/ProductListsPage";
import { DiscountPolicyPage } from "../pages/DiscountPolicyPage";
import { SaleVoucherFormPage } from "../pages/SaleVoucherFormPage";
import { SaleVoucherListPage } from "../pages/SaleVoucherListPage";
import { PurchaseVoucherFormPage } from "../pages/PurchaseVoucherFormPage";
import { PurchaseVoucherListPage } from "../pages/PurchaseVoucherListPage";
import { SupplierLedgerPage } from "../pages/SupplierLedgerPage";
import { ContractorLedgerPage } from "../features/contractorLedger/ContractorLedgerPage";
import { ClaimsPage } from "../features/claims/ClaimsPage";
import { SalariesGate } from "../features/salaries/SalariesGate";
import { hiddenSalariesRoutes, useSalariesAccess } from "../features/salaries/salariesAccess";
import { SupplierBalancePage } from "../pages/SupplierBalancePage";
import { CashVoucherPage } from "../features/cashVoucher/CashVoucherPage";
import { ClaimVoucherListPage } from "../features/claimVoucher/ClaimVoucherListPage";
import { PendingSupplierBillsPage } from "../features/supplierBills/PendingSupplierBillsPage";
import { SupplierBillPage } from "../features/supplierBills/SupplierBillPage";
import { ClaimVoucherPage } from "../features/claimVoucher/ClaimVoucherPage";
import { PicturesPage } from "../features/pictures/PicturesPage";
import { GatepassDispatchPage } from "../features/gatepassDispatch/GatepassDispatchPage";
import { CashVoucherListPage } from "../pages/CashVoucherListPage";
import { SettingsPage } from "../pages/SettingsPage";
import { HealthPage } from "../pages/HealthPage";
import { rememberRoute, routeBeforeReload } from "../features/navigation/resumeRoute";
import { SyncWaitingNotice } from "../features/sync/SyncWaitingNotice";
import { LogsPage } from "../pages/LogsPage";
import { WorkspacePage } from "../pages/WorkspacePage";
import type { AppRoute } from "./routes";
import { useDesktopApi } from "../hooks/useDesktopApi";
import { useNotifications } from "../state/NotificationsContext";
import { isRouteActive, NAV_ACTIVE } from "./visibleSections";
import { HiddenSection } from "./HiddenSection";
import { useRouteKeyboard } from "./useRouteKeyboard";
import { copy } from "../config/copy";
import { AuthScreen } from "../features/auth/AuthScreen";
import { BootstrapAdminScreen } from "../features/auth/BootstrapAdminScreen";
import { RookieScreen } from "../features/auth/RookieScreen";
import { ProfilePage } from "../features/auth/ProfilePage";
import { useReportVisibleScreens } from "../features/sync/useReportVisibleScreens";
import { useHiddenScreens } from "../features/sync/useHiddenScreens";
import { hiddenOnSite } from "../features/showroom/showroomMode";
import { useOwnSite } from "../features/showroom/useOwnSite";
import { ChangePasswordPage } from "../features/auth/ChangePasswordPage";
import { FloatingProfileMenu } from "../features/auth/FloatingProfileMenu";
import { SessionProvider } from "../features/auth/SessionContext";
import { WriteLeasesProvider } from "../features/sync/useWriteLease";
import { useAuthSession } from "../features/auth/useAuthSession";
import { canOpenRoute, hasPermission, HOME_ROUTE, isStoreOperator, landingRoute } from "../features/auth/session";
import { hiddenLedgerRoutes, useLedgersShown } from "../features/parties/ledgerVisibility";
import type { AuthUser, GatepassStatus } from "../types/desktopApi";
import { MunshiHomePage } from "../features/munshi/MunshiHomePage";
import { HomePage } from "../features/navigation/HomePage";
import { ColorTranslationPage } from "../features/colorTranslation/ColorTranslationPage";
import { ColorListLoader } from "../features/colorTranslation/ColorListLoader";
import { useAdminData } from "../features/users/useAdminData";
import { notificationTarget } from "../features/users/notificationTarget";
import type { UserNotification } from "../features/users/types";

export type { SavedProfile } from "../features/auth/session";

/** Screens that take the whole window (scanner stations); everything else sits under the navbar. */
const FULLSCREEN_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  "live-production",
  "live-dispatch",
  "live-return",
  "store-receiving",
  "store-issuing",
  "store-returning",
  "store-returning-out",
  "munshi-home",
  "munshi-stock",
  "store-scanning",
  "store-move-out",
]);

type WorkspaceTab = "messages" | "tasks" | "requests" | "notifications" | "activity";

export const App = () => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  // Automatic updates' "Restart Now" prompt is mounted beside App in main.tsx (AppUpdateWatcher).
  // Party ledgers and balances open only on the Accounts holder (ledgerVisibility.ts).
  const ledgersShown = useLedgersShown();
  const hiddenLedgers = hiddenLedgerRoutes(ledgersShown);
  // A reload of this window comes back to the screen it showed (resumeRoute.ts); a fresh start does not.
  const [route, setRoute] = useState<AppRoute>(() => routeBeforeReload() ?? HOME_ROUTE);
  React.useEffect(() => {
    rememberRoute(route);
  }, [route]);
  const [workspaceTab] = useState<WorkspaceTab>("tasks");
  const [selectedProductId, setSelectedProductId] = useState<string | undefined>(undefined);
  const [selectedPartyId, setSelectedPartyId] = useState<string | undefined>(undefined);
  // The customer Customer Balance opened the ledger on (26 Nov 2026); the ledger starts on them.
  const [ledgerPartyId, setLedgerPartyId] = useState<string | undefined>(undefined);
  /** The gatepass the Sale Voucher screen was opened for (from a notification). */
  const [saleVoucherGatepassId, setSaleVoucherGatepassId] = useState<string | undefined>(undefined);
  /** The raw material the workspace was opened for (from a stock-correction notification). */
  const [rawMaterialItemId, setRawMaterialItemId] = useState<string | undefined>(undefined);
  /** The machine program the Store page was opened on (a notification, or the Machine Program page). */
  const [storeProgramId, setStoreProgramId] = useState<string | undefined>(undefined);
  /** The machine program Reconciliation was opened for (Start Reconciliation on Machine Program). */
  const [reconcileProgramId, setReconcileProgramId] = useState<string | null>(null);
  // It is for that one visit: leaving the QR Generator lets the next visit open on its first tab.
  React.useEffect(() => {
    if (route !== "qr-generator") setReconcileProgramId(null);
  }, [route]);
  /** The gatepass the Gatepass screen opens straight into an edit (Edit on Gatepass List). For that one visit. */
  const [gatepassToEdit, setGatepassToEdit] = useState<string | undefined>(undefined);
  /** The gatepass the Gatepass screen opens to read: its QR scanned on Sale Voucher (26 Nov 2026). For that one visit. */
  const [gatepassToView, setGatepassToView] = useState<string | undefined>(undefined);
  const [gatepassListStatus, setGatepassListStatus] = useState<GatepassStatus | undefined>(undefined);
  React.useEffect(() => {
    if (route !== "gatepass") { setGatepassToEdit(undefined); setGatepassToView(undefined); }
  }, [route]);
  const [appVersion, setAppVersion] = useState("");

  const auth = useAuthSession({ api, push, route, setRoute });
  // A store operator's picked job, which decides what their sidebar lists.
  // Read by Escape, which must not move a store operator off the Store page (0.3.9).
  const routeRef = useRef(route);
  routeRef.current = route;
  const { session, sessionToken, savedProfiles, isAddingAccount, authView, authError, authSuccess, requestStatus, needsBootstrap } = auth;
  const admin = useAdminData({ api, push, session, sessionToken, setAuthError: auth.setAuthError });
  // Said at sign-in, not at the printer: a computer with no number range can neither create a
  // numbered document nor print a QR label, and both refuse far too late to be useful.
  useNumberRangeWarning(session?.id ?? null);
  useTimezoneWarning(session?.id ?? null);
  useClockWarning(session?.id ?? null);
  // Salaries show only on PC1 (with its password) and PC3 (owner, 8 Dec 2026; features/salaries/salariesAccess.ts).
  const salariesAccess = useSalariesAccess(session?.id);
  const hiddenSalaries = hiddenSalariesRoutes(salariesAccess.status);
  // Pages PC1 has hidden on this computer (cloud 062), for every account here.
  const hiddenFromPc1 = useHiddenScreens(session?.id);
  // A showroom computer shows the showroom's screens only (docs/65 phase 4, features/showroom/showroomMode.ts).
  const ownSite = useOwnSite(session?.id);
  const hiddenBySite = hiddenOnSite(ownSite);
  const hiddenRoutes = useMemo<ReadonlySet<AppRoute>>(
    () => new Set([...hiddenLedgers, ...hiddenSalaries, ...hiddenFromPc1, ...hiddenBySite]),
    [hiddenLedgers, hiddenSalaries, hiddenFromPc1, hiddenBySite]
  );
  // What this account sees here, for the Computers tab on PC1 (via this computer's sync report).
  useReportVisibleScreens(session, hiddenRoutes);

  // App version for the navbar; settings are read once so the main process warms its cache.
  React.useEffect(() => {
    void (async () => {
      const runtime = await api.getRuntime();
      await api.getSettings();
      setAppVersion(`v${runtime.appVersion}`);
    })();
    document.documentElement.removeAttribute("data-theme");
  }, [api]);

  const onBackup = useCallback(async () => {
    try {
      const backup = await api.createBackup();
      push("success", copy.backup.createdTitle, copy.backup.createdBody(backup.backupPath, Math.round(backup.sizeBytes / 1024)));
    } catch (error) {
      push("error", copy.backup.failedTitle, error instanceof Error ? error.message : copy.common.unknownError);
    }
  }, [api, push]);

  // Read through a ref so the keyboard handler stays stable across the 3-second
  // session refresh instead of re-registering on every tick.
  const sessionRef = useRef<AuthUser | null>(null);
  sessionRef.current = session;

  const onEscape = useCallback(() => {
    // Don't navigate if a child component has mounted a suppress-esc sentinel
    // (e.g. ProductFormPage add-group modals, PartyFormPage city dropdown open)
    if (document.querySelector("[data-suppress-esc]")) return;
    // Escape means "start again": the Store page for a store operator, the Dashboard for others.
    // On the Store page it stays put — going "back" to Receiving from Issuing would switch mode
    // under the operator. A scan box's own Escape only clears the box (useScanBox).
    const landing = landingRoute(sessionRef.current);
    if (isStoreRoute(landing) && isStoreRoute(routeRef.current)) return;
    setRoute(landing);
  }, []);

  useRouteKeyboard(setRoute, onBackup, onEscape);

  const navigateTo = useCallback((next: AppRoute, id?: string) => {
    setSelectedProductId(id);
    setGatepassListStatus(undefined);
    setRoute(next);
  }, []);
  const openCustomerLedger = useCallback((partyId: string) => {
    setLedgerPartyId(partyId);
    setRoute("customer-ledger");
  }, []);
  const navigateToParty = useCallback((next: AppRoute, id?: string) => {
    setSelectedPartyId(id);
    setRoute(next);
  }, []);
  const leaveForm = useCallback((next: AppRoute) => {
    setSelectedProductId(undefined);
    setSaleVoucherGatepassId(undefined);
    setRoute(next);
  }, []);
  /** A gatepass notice opens the Sale Voucher screen for that gatepass. */
  const openSaleVoucherForGatepass = useCallback((gatepassId: string) => {
    setSelectedProductId(undefined);
    setSaleVoucherGatepassId(gatepassId);
    setRoute("sale-voucher-form");
  }, []);
  /** Edit on Gatepass List: the Gatepass screen, opened on that gatepass's edit. */
  const editGatepass = useCallback((gatepassId: string) => {
    setGatepassToEdit(gatepassId);
    setRoute("gatepass");
  }, []);
  /** A sale voucher's gatepass QR, scanned on Sale Voucher: that gatepass on the Gatepass screen. */
  const viewGatepass = useCallback((gatepassId: string) => {
    setGatepassToView(gatepassId);
    setRoute("gatepass");
  }, []);
  /** The Gatepass screen's not-billed badge: Gatepass List on its Pending Billing tab. */
  const openNotBilledGatepasses = useCallback(() => {
    setSelectedProductId(undefined);
    setGatepassListStatus(GATEPASS_STATUS.CREATED);
    setRoute("gatepass-list");
  }, []);
  /** Every other gatepass notice opens the document itself, where its journey is shown. */
  const openGatepassDocument = useCallback((gatepassId: string) => {
    setSaleVoucherGatepassId(undefined);
    setSelectedProductId(gatepassId);
    setGatepassListStatus(undefined);
    setRoute("gatepass-list");
  }, []);
  /** A stock-correction notice opens that raw material, with its drawer already open. */
  const openRawMaterialItem = useCallback((itemId: string) => {
    setRawMaterialItemId(itemId);
    setRoute("raw-material");
  }, []);
  /**
   * A machine-program notice opens the Store page in Issuing on that program (0.3.9), where its
   * uppers are fetched; the Machine Program page can open one in either mode. The stored id travels,
   * and the main process still resolves it and judges whether it may be issued against — clicking a
   * notice is not authorisation.
   */
  const openStoreForProgram = useCallback((programId: string, mode: StoreMode = "issuing") => {
    setStoreProgramId(programId);
    setRoute(STORE_MODE_ROUTE[mode]);
  }, []);
  const onNotificationClick = useCallback(
    (notification: UserNotification) => {
      admin.handleNotificationClick(notification);
      const target = notificationTarget(notification);
      if (!target) return;
      if (target.route === "sale-voucher-form") openSaleVoucherForGatepass(target.gatepassId);
      else if (target.route === "gatepass-list") openGatepassDocument(target.gatepassId);
      else if (target.route === "store-issuing") openStoreForProgram(target.programId);
      else openRawMaterialItem(target.itemId);
    },
    [admin, openSaleVoucherForGatepass, openGatepassDocument, openRawMaterialItem, openStoreForProgram]
  );
  const leavePartyForm = useCallback((next: AppRoute) => {
    setSelectedPartyId(undefined);
    setRoute(next);
  }, []);

  // The bell and the profile, top right: in the Store page header, or in the top bar over every
  // other screen. A store operator has no sidebar and so no access requests to review (0.4.1).
  const headerActions = useMemo(() => {
    if (!session) return undefined;
    const requests = isStoreOperator(session)
      ? undefined
      : {
          count: pendingRequestCount(admin.accessRequests, admin.permissionRequests),
          panel: (
            <AccessRequestList
              isAdmin={session.role === USER_ROLE.ADMIN}
              accessRequests={admin.accessRequests}
              roleOptions={admin.roleOptions}
              onReviewAccessRequest={admin.handleReviewAccessRequest}
              permissionRequests={admin.permissionRequests}
              onReviewPermissionRequest={admin.handleReviewPermissionRequest}
            />
          ),
        };
    return (
      <HeaderActions
        user={session}
        notifications={admin.userNotifications}
        onNotificationClick={onNotificationClick}
        savedProfiles={savedProfiles}
        onSwitchProfile={auth.handleSwitchProfile}
        onAddAccount={auth.handleAddAccount}
        onLogout={auth.handleLogout}
        onChangePassword={() => setRoute("change-password")}
        onProfile={() => setRoute("profile")}
        requests={requests}
      />
    );
  }, [
    session,
    admin.accessRequests,
    admin.permissionRequests,
    admin.roleOptions,
    admin.handleReviewAccessRequest,
    admin.handleReviewPermissionRequest,
    admin.userNotifications,
    onNotificationClick,
    savedProfiles,
    auth,
  ]);

  // Every approved role gets the sidebar; what it lists comes from the role's permissions. Two do
  // not, and have the floating profile menu instead: a user still waiting for access (the Rookie
  // screen), and a store operator, who works on the Store page alone (0.4.1).
  const showNavbar = !!session && NAV_ACTIVE && session.accessStatus === ACCESS_STATUS.APPROVED && !isStoreOperator(session);
  // What is actually on screen: a page this user may not open falls back to Home (see `content`),
  // and the header must name that, not the route that was asked for.
  const shownRoute: AppRoute = session && canOpenRoute(session, route) && !hiddenRoutes.has(route) ? route : HOME_ROUTE;
  // The Store page draws the page header itself, on its sky; every other screen beside the
  // sidebar gets it here.
  const showPageHeader = showNavbar && !isAddingAccount && !isStoreRoute(shownRoute);
  const pageIdentity = showPageHeader ? pageIdentityOf(shownRoute) : null;

  const content = useMemo(() => {
    if (needsBootstrap) {
      return <BootstrapAdminScreen error={authError} onSubmit={auth.handleBootstrapSubmit} />;
    }

    if (!session || isAddingAccount) {
      return (
        <AuthScreen
          view={authView}
          error={authError}
          onSubmit={auth.handleAuthSubmit}
          onSwitch={auth.setAuthView}
          onCancel={session && isAddingAccount ? auth.cancelAddAccount : undefined}
          cloudAccounts={auth.accountsMode === "CLOUD"}
          needsEmail={auth.needsEmail}
        />
      );
    }

    if (session.accessStatus !== ACCESS_STATUS.APPROVED) {
      return (
        <RookieScreen
          requestStatus={requestStatus}
          onRequest={auth.handleRequestAccess}
          error={authError}
          cloudAccounts={auth.accountsMode === "CLOUD"}
        />
      );
    }

    // A page this role has not been given (a keyboard shortcut, a stale route after the
    // role changed) falls back to Home rather than to any one page.
    const home = <HomePage user={session} onNavigate={setRoute} hiddenRoutes={hiddenRoutes} listAllPages={!showNavbar} />;
    if (!canOpenRoute(session, route) || hiddenRoutes.has(route)) return home;

    const canOpenRawMaterial = canOpenRoute(session, "raw-material");
    /** Another page this user may open from this one (a page beside it, a button to it). */
    const mayOpen = (target: AppRoute) => canOpenRoute(session, target) && !hiddenRoutes.has(target) && isRouteActive(target);

    if (!isRouteActive(route)) {
      return <HiddenSection />;
    }

    switch (route) {
      case "profile":
        return (
          <ProfilePage
            username={session.username}
            onLogout={auth.handleLogout}
            onChangePassword={() => setRoute("change-password")}
            members={session.role === USER_ROLE.ADMIN ? admin.members : undefined}
            roleOptions={admin.roleOptions}
            roles={admin.roles}
            onPermissions={admin.handleMemberPermissions}
            onRevoke={admin.handleMemberRevoke}
            onRestore={admin.handleMemberRestore}
            onReview={admin.handleReviewAccessRequest}
            onSaveAccess={admin.handleSaveMemberAccess}
            onCreateRole={admin.handleCreateRole}
            onUpdateRole={admin.handleUpdateRole}
            onDeleteRole={admin.handleDeleteRole}
            onSwitchedToCloud={auth.adoptSession}
          />
        );
      case "change-password":
        return (
          <ChangePasswordPage
            onSubmit={auth.handleChangePassword}
            onCancel={() => setRoute("profile")}
            error={authError}
            success={authSuccess}
          />
        );
      case "home":
        return home;
      case "dashboard":
        return <DashboardPage />;
      case "stock":
        return <StockPage />;
      // Two pages, two permissions (routePermission above decided whether we got here at all).
      // Each stock page can open the other beside it, when this user may open the other (owner, 25 Nov 2026).
      case "upper-stock":
        return (
          <StockSplitView storageKey="stock-split.upper" main={(toggle) => <UpperStockPage toolbarEnd={toggle} />} companionLabel={PAGE_TITLES["carton-stock"]}
            mainLabel={PAGE_TITLES["upper-stock"]} mainIcon={NAV_ICONS.upper} mainTone="upper" companionIcon={NAV_ICONS.stock} companionTone="carton"
            companion={mayOpen("carton-stock") ? <CartonStockPage token={sessionToken ?? ""} /> : null} />
        );
      case "dana-stock":
        return <KindStockPage kind={RAW_MATERIAL_KIND.DANA} />;
      case "empty-carton":
        return <KindStockPage kind={STOCK_KIND.EMPTY_CARTON} />;
      case "carton-stock":
        return (
          <StockSplitView storageKey="stock-split.carton" main={(toggle) => <CartonStockPage token={sessionToken ?? ""} toolbarEnd={toggle} />} companionLabel={PAGE_TITLES["upper-stock"]}
            mainLabel={PAGE_TITLES["carton-stock"]} mainIcon={NAV_ICONS.stock} mainTone="carton" companionIcon={NAV_ICONS.upper} companionTone="upper"
            companion={mayOpen("upper-stock") ? <UpperStockPage showTitle={false} /> : null} />
        );
      case "stock-adjustment":
        return <StockAdjustmentPage />;
      case "stock-transfer":
        return <StockTransferPage />;
      case "showroom-bill":
        return <CashCustomerBillingPage key={selectedProductId ?? "new"} openBillId={selectedProductId} onLeave={() => navigateTo("home")} />;
      case "showroom-bill-list":
        return <CashBillListPage onNavigate={navigateTo} readOnly={ownSite !== SITE.SHOWROOM} isAdmin={session.role === USER_ROLE.ADMIN} />;
      // One workspace, three doors. The two deep-link routes keep the permission their old
      // page had, and open on the tab that replaced it.
      case "raw-material":
      case "raw-material-setup":
      case "raw-material-qr-generator":
        return (
          <RawMaterialWorkspace
            initialTab={route === "raw-material-setup" ? "setup" : route === "raw-material-qr-generator" ? "labels" : "stock"}
            username={session.username}
            permissions={session.permissions}
            allowAll={session.role === USER_ROLE.ADMIN}
            initialItemId={rawMaterialItemId}
            onInitialItemConsumed={() => setRawMaterialItemId(undefined)}
            // Raw Material Input is retired (v0.6.29): continuing a receipt opens the Store page's receiving.
            onNavigate={(next) => setRoute(next === "raw-material-input" ? "store-receiving" : next)}
          />
        );
      // The scanners offer a shortcut into the Raw Material workspace (that is where a
      // "PACKING NOT SET" refusal gets fixed), but only to an operator who can actually open
      // it — otherwise the button would land them back on the dashboard.
      case "raw-material-input":
        return (
          <RawMaterialInputPage
            token={sessionToken ?? ""}
            username={session.username}
            onBack={() => setRoute(landingRoute(session))}
            onNavigate={canOpenRawMaterial ? setRoute : undefined}
          />
        );
      case "raw-material-output":
        return (
          <RawMaterialOutputPage
            token={sessionToken ?? ""}
            username={session.username}
            onBack={() => setRoute(landingRoute(session))}
            onNavigate={canOpenRawMaterial ? setRoute : undefined}
          />
        );
      // The machines with their two contractors, and each machine's program for a day. Programs
      // open from the QR Generator; the old shift-planning workflow was retired in Phase 1.
      case "machine-program":
        return (
          <MachineProgramPage
            isAdmin={session.role === USER_ROLE.ADMIN}
            onAddParty={canOpenRoute(session, "party-form") ? () => navigateToParty("party-form") : undefined}
            // Open programs can be taken to the Store page by whoever works it (0.3.9).
            onOpenInStore={canOpenRoute(session, "store-receiving") ? openStoreForProgram : undefined}
            onOpenQrGenerator={canOpenRoute(session, "qr-generator") ? () => setRoute("qr-generator") : undefined}
            // Reconciliation lives in the QR Generator workspace; the program travels with the route.
            onStartReconciliation={canOpenRoute(session, "qr-generator") ? (programId) => {
              setReconcileProgramId(programId);
              setRoute("qr-generator");
            } : undefined}
          />
        );
      case "history":
      case "stock-history":
        return <HistoryPage />;
      case "production-history":
        return <ProductionHistoryPage />;
      case "live-production":
        return <LiveProductionPage />;
      case "daily-production":
        return <DailyProductionPage onRecordProduction={canOpenRoute(session, "manual-production") ? () => setRoute("manual-production") : undefined} />;
      case "scan-production":
        return <ScanProductionPage />;
      case "manual-production":
        return (
          <ManualProductionPage
            onOpenDaily={canOpenRoute(session, "daily-production") ? () => setRoute("daily-production") : undefined}
            onSetUpMachines={canOpenRoute(session, "machine-program") ? () => setRoute("machine-program") : undefined}
            onAddParty={canOpenRoute(session, "party-form") ? () => navigateToParty("party-form") : undefined}
          />
        );
      case "daily-dispatch":
        return <DailyDispatchPage />;
      case "gatepass-dispatch":
        return <GatepassDispatchPage token={sessionToken ?? ""} onOpenGatepass={canOpenRoute(session, "gatepass") && !hiddenRoutes.has("gatepass") ? viewGatepass : undefined} />;
      case "live-dispatch":
        return <LiveDispatchPage />;
      case "dispatch-history":
        return <DispatchHistoryPage />;
      case "live-return":
        return <LiveReturnPage />;
      case "return-history":
        return <ReturnHistoryPage />;
      // THE STORE PAGE (0.3.9): both modes render the SAME element, unkeyed, so switching mode keeps
      // the page — and both scan stations with their sessions — mounted.
      case "store-receiving":
      case "store-issuing":
      case "store-returning":
      case "store-returning-out":
        return (
          <StorePage
            mode={storeModeOfRoute(route)}
            token={sessionToken ?? ""}
            username={session.username}
            isAdmin={session.role === USER_ROLE.ADMIN}
            access={{
              stock: hasPermission(session, PERMISSION.STOCK),
              labels: hasPermission(session, PERMISSION.RAW_MATERIAL_QR_GENERATOR),
              settings: hasPermission(session, PERMISSION.SETTINGS) || hasPermission(session, PERMISSION.RAW_MATERIAL_SETUP),
              removeMaterial: hasPermission(session, PERMISSION.STORE_SCANNING),
            }}
            onModeChange={(next) => setRoute(STORE_MODE_ROUTE[next])}
            onNavigate={setRoute}
            onOpenCartonQr={canOpenRoute(session, "qr-generator") ? () => setRoute("qr-generator") : undefined}
            initialProgramId={storeProgramId}
            onInitialProgramConsumed={() => setStoreProgramId(undefined)}
            headerActions={headerActions}
          />
        );
      // The Munshi's station, and the raw material Stock section opened from it. Stock is the
      // store's own workspace section — the same component, the same data, the same checks —
      // with the Munshi's way back instead of the Move In operator's.
      case "munshi-home":
        return (
          <MunshiHomePage
            onNavigate={setRoute}
            access={{
              gatepass: hasPermission(session, PERMISSION.GATEPASS),
              stock: hasPermission(session, PERMISSION.STOCK),
            }}
          />
        );
      case "munshi-stock":
        return (
          <StoreWorkspacePage
            key={route}
            tab="stock"
            username={session.username}
            isAdmin={session.role === USER_ROLE.ADMIN}
            canPrintLabels={hasPermission(session, PERMISSION.RAW_MATERIAL_QR_GENERATOR)}
            backLabel={copy.munshi.home}
            stationLabel={copy.munshi.role}
            onDone={() => setRoute("munshi-home")}
            onNavigate={setRoute}
          />
        );
      case "store-scanning":
        return (
          <StoreScanningPage
            token={sessionToken ?? ""}
            username={session.username}
            onBack={() => setRoute(landingRoute(session))}
          />
        );
      case "store-move-out":
        return (
          <StoreMoveOutPage
            token={sessionToken ?? ""}
            username={session.username}
            onBack={() => setRoute(landingRoute(session))}
          />
        );
      case "gatepass":
        return (
          <GatepassPage
            token={sessionToken ?? ""}
            username={session.username}
            onNavigate={navigateTo}
            // Make Bill only for someone who may open Sale Voucher, on a computer that offers it.
            onMakeBill={canOpenRoute(session, "sale-voucher-form") && !hiddenRoutes.has("sale-voucher-form") ? openSaleVoucherForGatepass : undefined}
            onOpenNotBilled={canOpenRoute(session, "sale-voucher-form") && !hiddenRoutes.has("sale-voucher-form") && canOpenRoute(session, "gatepass-list") ? openNotBilledGatepasses : undefined}
            canEdit={hasPermission(session, PERMISSION.GATEPASS_EDIT)}
            editGatepassId={gatepassToEdit}
            viewGatepassId={gatepassToView}
          />
        );
      case "gatepass-list":
        return (
          <GatepassListPage
            token={sessionToken ?? ""}
            username={session.username}
            canCancel={hasPermission(session, PERMISSION.GATEPASS_CANCEL)}
            canDelete={hasPermission(session, PERMISSION.GATEPASS_DELETE)}
            onEdit={hasPermission(session, PERMISSION.GATEPASS_EDIT) ? editGatepass : undefined}
            permissions={session.permissions ?? []}
            isAdmin={session.role === "ADMIN"}
            initialGatepassId={selectedProductId}
            initialStatus={gatepassListStatus}
            onNavigate={navigateTo}
          />
        );
      // The two scanning desks: the same screen, one route each so each can be permissioned
      // separately. Which Gatepass is being scanned travels in the same id the list uses.
      case "gatepass-store-scan":
      case "gatepass-dispatch-scan":
        return (
          <GatepassScanPage
            gatepassId={selectedProductId ?? ""}
            desk={route === "gatepass-store-scan" ? "STORE" : "DISPATCH"}
            token={sessionToken ?? ""}
            username={session.username}
            onBack={() => setRoute("gatepass-list")}
          />
        );
      case "orders-entry":
        return <OrderEntryPage token={sessionToken ?? ""} canCancel={hasPermission(session, PERMISSION.ORDERS_CANCEL)} />;
      case "pending-orders":
        return <PendingOrdersPage token={sessionToken ?? ""} onEnterOrders={canOpenRoute(session, "orders-entry") ? () => setRoute("orders-entry") : undefined} />;
      case "party-list":
        return (
          <PartyListPage
            onNavigate={navigateToParty}
          />
        );
      case "party-form":
        return (
          <PartyFormPage
            partyId={selectedPartyId}
            onNavigate={leavePartyForm}
          />
        );
      case "customer-ledger":
        return (
          <CustomerLedgerPage
            key={ledgerPartyId ?? ""}
            initialPartyId={ledgerPartyId}
            onNavigate={navigateTo}
            onShowroom={ownSite === SITE.SHOWROOM}
          />
        );
      case "party-parcha":
        return <PartyParchaPage />;
      case "customer-balance":
        return <CustomerBalancePage onNavigate={setRoute} onOpenLedger={openCustomerLedger} />;
      case "product-list":
        return (
          <ProductListPage
            onNavigate={navigateTo}
          />
        );
      case "product-form":
        return (
          <ProductFormPage
            productId={selectedProductId}
            onNavigate={leaveForm}
          />
        );
      case "product-lists":
        return <ProductListsPage username={session.username} />;
      // Carton QRs and B-Carton Labels: two tabs of one workspace, each run for a chosen machine.
      // b-carton-generator is a deep link onto the B tab, so its permission keeps gating it.
      case "qr-generator":
      case "b-carton-generator":
        return (
          <QrGeneratorWorkspace
            key={route}
            username={session.username}
            initialTab={route === "b-carton-generator" ? "b-cartons" : reconcileProgramId ? "reconcile" : undefined}
            reconcileProgramId={reconcileProgramId}
            onNavigate={setRoute}
            onSetUpMachines={canOpenRoute(session, "machine-program") ? () => setRoute("machine-program") : undefined}
            canReceiveProduction={canOpenRoute(session, "live-production")}
            canUpperMoveOut={canOpenRoute(session, "raw-material-output")}
            canMachineProgram={canOpenRoute(session, "machine-program")}
          />
        );
      case "qr-management":
        return <QrManagementPage username={session.username} />;
      case "qr-journey":
        return <QrJourneyPage username={session.username} />;
      case "discount-policy":
        return <DiscountPolicyPage />;
      case "color-translation":
        return <ColorTranslationPage />;
      case "sale-voucher-form":
        return (
          <SaleVoucherFormPage
            voucherId={selectedProductId}
            fromGatepassId={saleVoucherGatepassId}
            token={sessionToken ?? ""}
            onNavigate={leaveForm}
            onOpenGatepass={canOpenRoute(session, "gatepass") && !hiddenRoutes.has("gatepass") ? viewGatepass : undefined}
          />
        );
      case "sale-voucher-list":
        return <SaleVoucherListPage onNavigate={navigateTo} />;
      case "cash-voucher-list":
        return (
          <CashVoucherListPage
            onNavigate={navigateTo}
          />
        );
      case "cash-voucher-form":
        return <CashVoucherPage voucherId={selectedProductId} />;
      case "claim-voucher":
        return <ClaimVoucherPage key={selectedProductId ?? "new"} voucherId={selectedProductId} />;
      case "claim-voucher-list":
        return <ClaimVoucherListPage onNavigate={navigateTo} />;
      case "pictures":
        return <PicturesPage />;
      case "pending-supplier-bills":
        return <PendingSupplierBillsPage onNavigate={navigateTo} />;
      case "supplier-bill":
        return <SupplierBillPage key={selectedProductId ?? "none"} target={selectedProductId} onNavigate={navigateTo} />;
      case "purchase-voucher-list":
        return (
          <PurchaseVoucherListPage
            onNavigate={navigateTo}
          />
        );
      case "purchase-voucher-form":
        return (
          <PurchaseVoucherFormPage
            voucherId={selectedProductId}
            onNavigate={leaveForm}
          />
        );
      case "supplier-ledger":
        return (
          <SupplierLedgerPage
            onNavigate={navigateTo}
          />
        );
      case "supplier-balance":
        return <SupplierBalancePage onNavigate={setRoute} />;
      case "contractor-ledger":
        return <ContractorLedgerPage onNavigate={navigateTo} />;
      case "party-claims":
        return <ClaimsPage canPost={session.role === USER_ROLE.ADMIN} />;
      case "salaries":
        return <SalariesGate />;
      case "settings":
        return <SettingsPage isAdmin={session.role === USER_ROLE.ADMIN} />;
      case "health":
        return <HealthPage />;
      case "logs":
        return <LogsPage />;
      case "workspace":
        return (
          <WorkspacePage
            api={api}
            token={sessionToken ?? ""}
            initialTab={workspaceTab}
          />
        );
      default:
        return home;
    }
  }, [
    admin.members,
    admin.roleOptions,
    admin.roles,
    auth,
    authError,
    authSuccess,
    authView,
    isAddingAccount,
    needsBootstrap,
    hiddenRoutes,
    showNavbar,
    leaveForm,
    leavePartyForm,
    navigateTo,
    navigateToParty,
    openSaleVoucherForGatepass,
    openNotBilledGatepasses,
    editGatepass,
    gatepassToEdit,
    gatepassToView,
    gatepassListStatus,
    viewGatepass,
    requestStatus,
    route,
    saleVoucherGatepassId,
    selectedPartyId,
    selectedProductId,
    session,
    sessionToken,
    headerActions,
    storeProgramId,
    workspaceTab,
  ]);

  return (
    <SessionProvider user={session} token={sessionToken}>
      {/* One lease answer for every screen (useWriteLease): no "read only" flash as a pane opens. */}
      <WriteLeasesProvider>
        <div className="app-shell">
          {session && showNavbar && !isAddingAccount && (
            <Navbar
              current={route}
              onSelect={setRoute}
              appVersion={appVersion}
              onBackup={onBackup}
              user={session}
              hiddenRoutes={hiddenRoutes}
            />
          )}

          {session && !showNavbar && !isAddingAccount && !(isStoreOperator(session) && isStoreRoute(route)) && (
            <FloatingProfileMenu
              user={session}
              savedProfiles={savedProfiles}
              onSwitchProfile={auth.handleSwitchProfile}
              onAddAccount={auth.handleAddAccount}
              onLogout={auth.handleLogout}
              onChangePassword={() => setRoute("change-password")}
              onProfile={() => setRoute("profile")}
            />
          )}

          {/* A Dashboard card's page wears its card's colour (theme.css [data-page-tone]) (pageIdentity.ts). */}
          <div className="app-main" data-page-tone={pageIdentity?.tone}>
            {showPageHeader ? (
              <div className="app-head">
                <PageHeader
                  title={PAGE_TITLES[shownRoute]}
                  actions={headerActions}
                  onDashboard={shownRoute === HOME_ROUTE ? undefined : () => setRoute(HOME_ROUTE)}
                />
              </div>
            ) : null}
            <main className={`page-content${!showNavbar || FULLSCREEN_ROUTES.has(route) ? " page-content--fullscreen" : ""}`}>
              {session && !isAddingAccount ? <SyncWaitingNotice onOpenHealth={() => setRoute("health")} /> : null}
              {session && !isAddingAccount ? <ColorListLoader key={session.id} /> : null}
              {content}
            </main>
          </div>

          <NotificationCenter />
        </div>
      </WriteLeasesProvider>
    </SessionProvider>
  );
};
