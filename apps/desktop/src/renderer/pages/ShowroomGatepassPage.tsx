import React, { useMemo, useState } from "react";
import { StateView } from "../components/shared/StateView";
import { copy } from "../config/copy";
import { useNotifications } from "../state/NotificationsContext";
import { toIsoDate } from "../utils/dates";
import { openGatepassPrintWindow } from "../utils/gatepassPrint";
import { ArticleGridCard } from "../features/gatepass/ArticleGridCard";
import { ArticlePicker } from "../features/gatepass/ArticlePicker";
import { ViewingActions } from "../features/gatepass/GatepassActions";
import { GatepassDocumentView } from "../features/gatepass/GatepassDocumentView";
import { GatepassNavigator } from "../features/gatepass/GatepassNavigator";
import { GatepassStatusBadge } from "../features/gatepass/GatepassStatusBadge";
import { GatepassSteps } from "../features/gatepass/GatepassSteps";
import { GatepassSummaryPanel } from "../features/gatepass/GatepassSummaryPanel";
import { articlesBlocker, buildDraftFromDocument, dozensText, groupArticles, listArticleOptions } from "../features/gatepass/gatepassDraft";
import { useArticleImages } from "../features/gatepass/useArticleImages";
import { useGatepassDraft } from "../features/gatepass/useGatepassDraft";
import { CancelShowroomDialog } from "../features/showroomBill/CancelShowroomDialog";
import { CustomerSection, type CustomerFields } from "../features/showroomBill/CustomerSection";
import { ShowroomGatepassHead } from "../features/showroomBill/ShowroomGatepassHead";
import { customerFacts, toFactoryGatepass } from "../features/showroomBill/showroomAdapters";
import type { ShowroomGatepass } from "../features/showroomBill/showroomBillReply";
import { useShowroomGatepassNavigation, useShowroomStock, useShowroomWrites } from "../features/showroomBill/useShowroomBills";

// SHOWROOM GATEPASS (owner, 17 Dec 2026: "same as it is in factory software, but for showroom"; docs/65 phase 4
// step 4.2). The factory Gatepass screen's own parts (GatepassPage.tsx): article cards over the SHOWROOM's stock, the
// summary on the right, ‹ › by number, Print and Make Bill. The walk-in customer stands where the party does; there is
// no balance and no transport. Saving takes the cartons out of the showroom at once (no QR scan there); the main
// process re-reads the stock inside its transaction and refuses a line the showroom no longer holds.

interface ShowroomGatepassPageProps {
  /** Open the gatepass on the showroom bill screen to bill it. */
  onMakeBill: (gatepassId: string) => void;
}

const text = copy.showroomBill;
const NO_CUSTOMER: CustomerFields = { customerName: "", customerPhone: "", remarks: "" };
const NO_BALANCE = { status: "hidden" } as const;

export const ShowroomGatepassPage: React.FC<ShowroomGatepassPageProps> = ({ onMakeBill }) => {
  const { push } = useNotifications();
  const { stock, grid, reloadStock } = useShowroomStock();
  const { draft, expandedArticle, isDirty, addArticle, removeArticle, toggleExpanded, setQuantity, clear } = useGatepassDraft(grid);
  const nav = useShowroomGatepassNavigation();
  const writes = useShowroomWrites();
  const [customer, setCustomer] = useState<CustomerFields>(NO_CUSTOMER);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<ShowroomGatepass | null>(null);

  const viewing = nav.viewing;
  const factoryViewing = useMemo(() => (viewing ? toFactoryGatepass(viewing) : null), [viewing]);
  const documentDraft = useMemo(() => (factoryViewing ? buildDraftFromDocument(factoryViewing) : null), [factoryViewing]);
  const shownDraft = documentDraft ?? draft;
  const images = useArticleImages(shownDraft.articles.map((article) => article.article));
  const articleGroups = useMemo(() => groupArticles(draft.articles), [draft.articles]);
  const articleOptions = useMemo(() => listArticleOptions(grid), [grid]);
  const blocker = articlesBlocker(draft);

  const resetDraft = () => {
    clear();
    setCustomer(NO_CUSTOMER);
    setSubmitError(null);
    void reloadStock();
  };

  const startNew = () => {
    if (isDirty && !window.confirm(copy.gatepass.discardDraft)) return;
    resetDraft();
    nav.close();
  };

  const create = async () => {
    if (blocker || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    const lines = draft.lines.map((line) => ({ productVariantId: line.productVariantId, quantity: line.quantity }));
    const saved = await writes.saveGatepass({ businessDate: toIsoDate(), ...customer, lines });
    setSubmitting(false);
    if (!saved.ok) {
      setSubmitError(saved.reason);
      push("error", copy.toast.failed, saved.reason);
      void reloadStock();
      return;
    }
    const next = { label: copy.noticeActions.makeBill, onClick: () => onMakeBill(saved.value.id) };
    push("success", copy.gatepass.createdToast(saved.value.code), text.gatepassSaved(dozensText(saved.value.totalCartons)), undefined, next);
    resetDraft();
    nav.show(saved.value);
  };

  const printViewing = () => {
    if (factoryViewing && !openGatepassPrintWindow(factoryViewing)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked);
  };

  const cancelGatepass = async (gatepass: ShowroomGatepass, reason: string): Promise<string | null> => {
    const result = await writes.cancelGatepass(gatepass.id, reason);
    if (!result.ok) return result.reason;
    push("success", copy.toast.updated, text.gatepassCancelled(gatepass.code));
    nav.show(result.value);
    void reloadStock();
    return null;
  };

  const renderArticles = () => {
    if (stock.loading && grid.rows.length === 0) return <StateView kind="loading" compact />;
    if (stock.error) return <StateView kind="error" compact message={stock.error} onRetry={() => void reloadStock()} />;
    if (grid.rows.length === 0) return <StateView kind="empty" compact title={text.noStockTitle} hint={text.noStockHint} />;
    if (draft.articles.length === 0) return <StateView kind="empty" compact title={copy.gatepass.noArticlesTitle} hint={copy.gatepass.noArticlesHint} />;
    return (
      <div className="gp-article-list" data-testid="gatepass-articles">
        {articleGroups.map((group) => (
          <ArticleGridCard key={group.article} group={group} grid={grid} expanded={expandedArticle === group.article} image={images[group.article]}
            canAddColour={false} onToggle={() => toggleExpanded(group.article)} onRemove={() => removeArticle(group.article)}
            onQuantityChange={(variantId, typed) => { setQuantity(variantId, typed); setSubmitError(null); }} onColourAdded={() => void reloadStock()} />
        ))}
      </div>
    );
  };

  const renderDraft = () => (
    <div className="gp-work">
      {submitError && <div className="gp-alert gp-alert--error" role="alert" data-testid="gatepass-submit-error"><strong>{submitError}</strong></div>}
      <CustomerSection fields={customer} onChange={(patch) => setCustomer((prev) => ({ ...prev, ...patch }))} />
      <section className="card gp-card gp-section gp-articles">
        <div className="gp-section-head-row">
          <h2 className="gp-section-title">{copy.gatepass.articlesSection}</h2>
          <ArticlePicker options={articleOptions} disabled={Boolean(stock.error) || grid.rows.length === 0} onPick={(article) => { addArticle(article); setSubmitError(null); }} />
        </div>
        {renderArticles()}
      </section>
    </div>
  );

  const renderTopActions = () =>
    viewing && factoryViewing ? (
      <ViewingActions document={factoryViewing} onPrint={printViewing}
        onMakeBill={viewing.status === "CANCELLED" ? undefined : () => onMakeBill(viewing.id)}
        onCancel={viewing.status === "OPEN" ? () => setCancelling(viewing) : undefined} />
    ) : (
      <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={Boolean(blocker) || submitting} data-testid="gatepass-create">
        {submitting ? copy.gatepass.creating : copy.gatepass.createGatepass}
      </button>
    );

  return (
    <div className="page gatepass-page gp-compose doc-themed">
      <header className="gp-topbar">
        <div className="gp-topbar-main">
          <h1 className={`page-title${viewing ? " page-detail-title" : ""}`} data-testid="gatepass-title">{viewing ? `${text.gatepassTitle} ${viewing.code}` : text.gatepassTitle}</h1>
          {factoryViewing ? <GatepassStatusBadge status={factoryViewing.status} /> : <GatepassSteps partyDone articlesDone={!blocker} firstStep={text.customerSection} />}
        </div>
        <div className="gp-topbar-actions">
          <div className="gp-topbar-group">
            <GatepassNavigator prefix="SHRMGP -" current={viewing?.gatepassNumber ?? null} latest={nav.latest} busy={nav.busy} onGo={(n) => void nav.goTo(n)} onNew={nav.close} />
            <button type="button" className="btn btn-secondary" onClick={startNew} data-testid="gatepass-new">+ {copy.gatepass.newGatepass}</button>
          </div>
          <span className="gp-topbar-divider" aria-hidden="true" />
          {renderTopActions()}
        </div>
      </header>

      <div className="gp-workspace">
        {viewing && factoryViewing && documentDraft
          ? <GatepassDocumentView document={factoryViewing} draft={documentDraft} balance={NO_BALANCE} images={images} head={<ShowroomGatepassHead gatepass={viewing} />} />
          : renderDraft()}
        <GatepassSummaryPanel party={viewing ? customerFacts(viewing) : customerFacts({ customerName: customer.customerName.trim() || null, customerPhone: customer.customerPhone.trim() || null })}
          draft={shownDraft} images={images} blocker={viewing ? null : blocker} />
      </div>

      {cancelling && (
        <CancelShowroomDialog code={cancelling.code} facts={[{ label: copy.gatepass.totalCartons, value: dozensText(cancelling.totalCartons) }]}
          explain={text.cancelGatepassExplain} onCancel={(reason) => cancelGatepass(cancelling, reason)} onClose={() => setCancelling(null)} />
      )}
    </div>
  );
};
