import React, { useCallback, useEffect, useRef, useState } from "react";
import { CARTON_STOCK_PAGE_SIZE, SITE, STOCK_VIEW, type CartonStockMatrix, type Site, type StockView } from "@erp/domain";
import { SearchField } from "../../components/shared/SearchField";
import { TabStrip, type TabStripItem } from "../../components/shared/TabStrip";
import { StateView } from "../../components/shared/StateView";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { ActionMenu } from "../../components/shared/ActionMenu";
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
 * ONE ROW OF TABS (owner, 2 Jan 2027: "too many tabs and hierarchy, all messy"): where the cartons are, and B maal, side
 * by side, never a row of tabs inside another. Factory first (the cartons a gatepass here can take), then Showroom,
 * In transit, All, and B Maal last. A showroom computer, or a person given only Showroom, sees Showroom | In transit
 * (showroomMode.stockViewsFor), and no B maal (it is the factory's, 29 Dec 2026).
 */
type Place = StockView | "B";
const B_MAAL: Place = "B";
const VIEW_ORDER: readonly StockView[] = [STOCK_VIEW.FACTORY, STOCK_VIEW.SHOWROOM, STOCK_VIEW.TRANSIT, STOCK_VIEW.ALL];

const placeTabs = (views: readonly StockView[], withB: boolean): TabStripItem<Place>[] => [
  ...VIEW_ORDER.filter((view) => views.includes(view)).map((view) => ({ id: view, label: text.views[view] })),
  ...(withB ? [{ id: B_MAAL, label: text.tabB }] : []),
];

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

/** Every colour but B, one matrix per article, at the place the page's tab chose. toolbarEnd: the side-by-side button. */
const ColourStockPanel: React.FC<{ toolbarEnd?: React.ReactNode; site: Site; view: StockView }> = ({ toolbarEnd = null, site, view }) => {
  const api = useDesktopApi();
  const [series, setSeries] = useState("");
  const { isAdmin } = useSession();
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
  // Another place starts again from its first articles.
  const { setPage } = stock;
  useEffect(() => { setPage(1); }, [view, setPage]);

  const nothingToExport = !stock.data || stock.data.articleCount === 0;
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
          {/* PDF and Excel in one menu (Hick): both are what the search, series and tab show. */}
          <ActionMenu label={text.exportMenu} groups={[{ label: "", items: [
            { id: "pdf", label: copy.stockPdf.button, disabled: nothingToExport || pdf.making, onSelect: () => void pdf.download(stock.search, series, view) },
            { id: "excel", label: copy.stockExport.button, disabled: nothingToExport || excel.making, onSelect: () => void excel.download(stock.search, series, view) },
          ] }]} />
          {toolbarEnd}
        </div>
        {body()}
      </div>
  );
};


/** Carton Stock: the colours, and B maal on a tab of its own (owner, 29 Dec 2026). */
/** token: the session, for Add B's article list (the main process authorises it). */
// B maal is the factory's (owner, 29 Dec 2026): a showroom computer shows the colours only, with no B tab.
export const CartonStockPage: React.FC<{ toolbarEnd?: React.ReactNode; token?: string }> = ({ toolbarEnd = null, token = "" }) => {
  const { user, isAdmin } = useSession();
  const site = useOwnSite(user?.id);
  const views = stockViewsFor(site, isAdmin);
  const tabs = placeTabs(views, site !== SITE.SHOWROOM);
  const [chosen, setChosen] = useState<Place>(STOCK_VIEW.FACTORY);
  // A tab this computer or person does not have falls back to the first one it does.
  const place = tabs.some((tab) => tab.id === chosen) ? chosen : (tabs[0]?.id ?? STOCK_VIEW.SHOWROOM);
  return (
    <div className="page-stack carton-stock-page">
      <TabStrip items={tabs} active={place} onSelect={setChosen} label={text.tabsLabel} className="cs-tabs tab-strip--pill" />
      {place === B_MAAL ? <BStockPanel toolbarEnd={toolbarEnd} token={token} /> : <ColourStockPanel toolbarEnd={toolbarEnd} site={site} view={place} />}
    </div>
  );
};
