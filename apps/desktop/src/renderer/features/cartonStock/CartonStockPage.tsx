import React, { useCallback, useRef, useState } from "react";
import { CARTON_STOCK_PAGE_SIZE, SITE, STOCK_VIEW, type CartonStockMatrix, type Site, type StockView } from "@erp/domain";
import { SearchField } from "../../components/shared/SearchField";
import { TabStrip, type TabStripItem } from "../../components/shared/TabStrip";
import { StateView } from "../../components/shared/StateView";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { PdfDownloadButton } from "../../components/shared/PdfDownloadButton";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { DATA_KIND } from "../../../shared/dataChange";
import { useStockList, type StockRead } from "../kindStock/useStockList";
import { ProductionStatusBox } from "../productionDay/ProductionStatusBox";
import { countedDayLabel, useTodayMark } from "../productionDay/useProductionDay";
import { CartonMatrixList } from "./CartonMatrixList";
import { CartonCardsSkeleton, CartonStockSkeleton } from "./CartonStockSkeleton";
import { parseCartonMatrixReply } from "./cartonMatrixReply";
import { dozenFigure } from "./CartonMatrix";
import { SeriesPicker } from "./SeriesPicker";
import { useCartonStockExcel } from "./useCartonStockExcel";
import { useCartonStockPdf } from "./useCartonStockPdf";
import { useLoadMoreOnScroll } from "./useLoadMoreOnScroll";
import { useSession } from "../auth/SessionContext";
import { stockViewsFor } from "../showroom/showroomMode";
import { useOwnSite } from "../showroom/useOwnSite";
import { ShowroomWorthCard } from "./ShowroomWorthCard";
import { BStockPanel } from "./BStockPanel";

// CARTON STOCK, FOR AN ADMINISTRATOR: the cartons in store, one matrix per article (the owner's
// design), with a search and an article series picker. It only shows stock. Another computer's movement reaches
// this page through sync's CARTONS announcement, and the page re-reads the main process's figures.
//
// The list has no pages: it shows 20 articles, and 20 more each time its end scrolls near. Every
// read asks for all the articles shown so far, so a re-read after a change keeps the same list.
//
// docs/56 (26 Nov 2026): the shared search ("/" to search, × to clear) like every other list; a re-read keeps the
// cards on screen, dimmed (aria-busy); the side-by-side button sits in this toolbar, one row of controls.
// Export PDF (owner, 2 Dec 2026): every article the search and series show, not only the ones scrolled to.

const text = copy.cartonStock;
const CARTON_CHANGES = [DATA_KIND.CARTONS, DATA_KIND.PRODUCTS] as const;
/** The picker's "All" before the first read answers. */
const NOTHING_HELD = { articles: 0, cartons: 0 };

/**
 * All | Factory | Showroom | In transit (docs/65 phases 2-3). It opens on Factory: the cartons a gatepass here can take.
 * A showroom computer, or a person given only Showroom, sees Showroom | In transit (showroomMode.stockViewsFor).
 */
const viewTabs = (views: readonly StockView[]) => views.map((view) => ({ id: view, label: text.views[view] }));

interface MatricesProps {
  data: CartonStockMatrix;
  view: StockView;
  refreshing: boolean;
  filtered: boolean;
  loadingMore: boolean;
  /** Marks the list's end: when it scrolls near, the next articles are asked for. */
  endMarker: React.RefObject<HTMLDivElement | null>;
}

const NoCartons: React.FC<{ filtered: boolean; view: StockView }> = ({ filtered, view }) => {
  if (filtered) return <StateView kind="empty" title={text.noMatchTitle} hint={text.noMatchHint} />;
  if (view === STOCK_VIEW.SHOWROOM) return <StateView kind="empty" title={text.showroomEmptyTitle} hint={text.showroomEmptyHint} />;
  if (view === STOCK_VIEW.TRANSIT) return <StateView kind="empty" title={text.transitEmptyTitle} hint={text.transitEmptyHint} />;
  return <StateView kind="empty" title={text.emptyTitle} hint={text.emptyHint} />;
};

const Matrices: React.FC<MatricesProps> = ({ data, view, refreshing, filtered, loadingMore, endMarker }) => {
  if (data.articleCount === 0) return <NoCartons filtered={filtered} view={view} />;
  return (
    <>
      <div className={refreshing ? "stock-results is-refreshing" : "stock-results"} aria-busy={refreshing || undefined}>
        <CartonMatrixList articles={data.articles} />
      </div>
      {loadingMore ? <CartonCardsSkeleton count={2} message={text.loadingMore} /> : null}
      <div ref={endMarker} className="cs-list-end" aria-hidden="true" />
    </>
  );
};

/** Every colour but B, one matrix per article. toolbarEnd: the side-by-side button (StockSplitView). */
/** site: this computer's (the page reads it once, for both tabs). */
const ColourStockPanel: React.FC<{ toolbarEnd?: React.ReactNode; site: Site }> = ({ toolbarEnd = null, site }) => {
  const api = useDesktopApi();
  const [series, setSeries] = useState("");
  const { isAdmin } = useSession();
  const views = stockViewsFor(site, isAdmin);
  const [chosenView, setView] = useState<StockView>(STOCK_VIEW.FACTORY);
  const view = views.includes(chosenView) ? chosenView : views[0];
  const searchRef = useRef<HTMLInputElement>(null);
  const read = useCallback<StockRead<CartonStockMatrix>>(
    // The hook's page counts the parts loaded so far: page 3 shows the first 60 articles.
    async ({ search, page }) => parseCartonMatrixReply(await api.getCartonStockMatrix({ search, series, shown: page * CARTON_STOCK_PAGE_SIZE, view })),
    [api, series, view]
  );
  const stock = useStockList(read, CARTON_CHANGES);
  const pdf = useCartonStockPdf();
  const excel = useCartonStockExcel();
  // Grey until today's production is completed on the Manual Production page, then green (owner, 14 Nov 2026).
  const today = useTodayMark();
  const chooseSeries = (value: string) => {
    setSeries(value);
    stock.setPage(1);
  };
  const chooseView = (value: StockView) => {
    setView(value);
    stock.setPage(1);
  };

  const shown = stock.data?.articles.length ?? 0;
  const hasMore = shown < (stock.data?.articleCount ?? 0);
  const loadingMore = stock.loading && hasMore && stock.page * CARTON_STOCK_PAGE_SIZE > shown;
  const showMore = useCallback(() => stock.setPage((page) => page + 1), [stock.setPage]);
  const endMarker = useLoadMoreOnScroll<HTMLDivElement>(showMore, hasMore && !stock.loading && !stock.error);

  if (!stock.data && !stock.error) return <CartonStockSkeleton />;

  const body = () => {
    if (stock.error) return <StateView kind="error" title={text.failed} message={stock.error} onRetry={stock.retry} />;
    if (!stock.data) return null;
    // Loading more articles is not a re-read of the ones on screen: only a re-read dims them.
    return <Matrices data={stock.data} view={view} refreshing={stock.loading && !loadingMore} filtered={stock.searching || series !== ""} loadingMore={loadingMore} endMarker={endMarker} />;
  };

  return (
      <div className="cs-panel">
        <TabStrip items={viewTabs(views)} active={view} onSelect={chooseView} label={text.viewsLabel} className="cs-views" />
        {/* The total and today's production first (owner, 16 Nov 2026), then the search and series under them. */}
        <div className="cs-overview">
          {stock.data && !stock.error ? (
            <KpiCard className="cs-summary cs-summary--hero" label={text.totalCardLabelOf[view]} value={dozenFigure(stock.data.totalCartons)}
              sub={text.totalCardSub(stock.data.articleCount, stock.data.totalCartons.toLocaleString(), stock.searching || series !== "")} />
          ) : null}
          {/* The owner's figure (docs/65): the showroom's worth, for an administrator on a factory computer. */}
          {view === STOCK_VIEW.SHOWROOM && isAdmin && site !== SITE.SHOWROOM ? <ShowroomWorthCard /> : null}
          {site === SITE.SHOWROOM ? null : <ProductionStatusBox variant="card" mark={today.value?.mark ?? null} loading={today.loading} error={today.error} cardLabel={countedDayLabel(today.value)} />}
        </div>
        <div className="cs-toolbar stock-toolbar">
          <SearchField value={stock.search} onChange={stock.setSearch} label={text.searchLabel} placeholder={text.searchPlaceholder}
            clearLabel={copy.kindStock.searchClear} shortcutHint={copy.kindStock.searchShortcut} inputRef={searchRef} />
          <SeriesPicker value={series} options={stock.data?.seriesOptions ?? []} allSeries={stock.data?.allSeries ?? NOTHING_HELD} onChange={chooseSeries} />
          <PdfDownloadButton label={copy.stockPdf.button} ariaLabel={copy.stockPdf.carton.buttonLabel} busy={pdf.making}
            disabled={pdf.making || !stock.data || stock.data.articleCount === 0} onClick={() => void pdf.download(stock.search, series, view)} />
          <PdfDownloadButton label={copy.stockExport.button} ariaLabel={copy.stockExport.buttonLabel(copy.stockPdf.carton.title)} busy={excel.making}
            disabled={excel.making || !stock.data || stock.data.articleCount === 0} onClick={() => void excel.download(stock.search, series, view)} />
          {toolbarEnd}
        </div>
        {body()}
      </div>
  );
};

type StockTab = "colours" | "b";
const TABS: TabStripItem<StockTab>[] = [
  { id: "colours", label: text.tabColours },
  { id: "b", label: text.tabB },
];

/** Carton Stock: the colours, and B maal on a tab of its own (owner, 29 Dec 2026). */
/** token: the session, for Add B's article list (the main process authorises it). */
// B maal is the factory's (owner, 29 Dec 2026): a showroom computer shows the colours only, with no B tab.
export const CartonStockPage: React.FC<{ toolbarEnd?: React.ReactNode; token?: string }> = ({ toolbarEnd = null, token = "" }) => {
  const [tab, setTab] = useState<StockTab>("colours");
  const { user } = useSession();
  const site = useOwnSite(user?.id);
  const onShowroom = site === SITE.SHOWROOM;
  return (
    <div className="page-stack carton-stock-page">
      {onShowroom ? null : <TabStrip items={TABS} active={tab} onSelect={setTab} label={text.tabsLabel} className="cs-tabs" />}
      {tab === "b" && !onShowroom ? <BStockPanel toolbarEnd={toolbarEnd} token={token} /> : <ColourStockPanel toolbarEnd={toolbarEnd} site={site} />}
    </div>
  );
};
