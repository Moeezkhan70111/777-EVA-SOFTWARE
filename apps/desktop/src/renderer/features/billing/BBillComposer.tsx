import React, { useEffect, useMemo, useRef, useState } from "react";
import { dozenFigure } from "../cartonStock/CartonMatrix";
import { useSlashToSearch } from "../../hooks/useSlashToSearch";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { GatepassStockRow, Party } from "../../types/desktopApi";
import { SearchSelect, type SelectOption } from "../gatepass/SearchSelect";
import { gatepassPartyOptions } from "../gatepass/useGatepassData";
import { withFigures, type BillLine } from "./billLines";
import { bArticleOptions, parseBStockReply, type BArticleOption, type BStockRow } from "../cartonStock/bStockData";

// A B bill (owner, 28 Dec 2026): B maal is mixed colours, so it goes out without a gatepass and
// is billed straight here. The desk picks the party, then each article + size (B maal has no
// colour, 29 Dec 2026: the line names it through its MIX colour), at the B price from the domain's
// rule (25 Dec 2026), with no less. Quantities are typed on the lines below. Saving takes B maal
// out of that article + size, below zero when it holds less (bStock.ts in @erp/data).

const PARTY_PAGE_SIZE = 1000;

type BOption = BArticleOption;

/** One row of the article list: the article, its size as a chip, its group, and a tick when it is on the bill already. */
const BOptionRow: React.FC<{ option: BOption; onBill: boolean }> = ({ option, onBill }) => (
  <span className="b-option">
    <span className="b-option-article">{option.article}</span>
    <span className="b-option-size">{option.size}</span>
    <span className="b-option-group">{option.groupName ?? ""}</span>
    <span className={option.cartons < 0 ? "b-option-stock is-minus" : "b-option-stock"}>{copy.billing.bInStock(dozenFigure(option.cartons))}</span>
    {onBill ? <span className="b-option-on-bill">✓ {copy.billing.bOnBill}</span> : null}
  </span>
);

/** One option per article + size, with its B maal: B maal has no colour. */
export const bBillOptions = bArticleOptions;

interface BBillComposerProps {
  token: string;
  partyId: string;
  onPartyChange: (party: Party) => void;
  lines: readonly BillLine[];
  onAdd: (line: BillLine) => void;
  disabled?: boolean;
}

const useBBillSources = (token: string) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const [parties, setParties] = useState<Party[]>([]);
  const [rows, setRows] = useState<GatepassStockRow[]>([]);
  const [bRows, setBRows] = useState<BStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.listParties({ status: "ACTIVE", page: 1, pageSize: PARTY_PAGE_SIZE, sortBy: "party_name", sortOrder: "ASC" }),
      api.listGatepassStoreStock({ token }),
      api.getBStock({ search: "" }),
    ])
      .then(([partyPage, stock, bReply]) => {
        if (cancelled) return;
        setParties(gatepassPartyOptions(partyPage.rows ?? []));
        setRows(stock.rows ?? []);
        const bStock = parseBStockReply(bReply);
        setBRows(bStock.ok ? bStock.data.rows : []);
      })
      .catch(() => { if (!cancelled) push("error", copy.toast.loadFailed, copy.billing.bLoadFailed); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [api, push, token]);
  return { parties, rows, bRows, loading };
};

export const BBillComposer: React.FC<BBillComposerProps> = ({ token, partyId, onPartyChange, lines, onAdd, disabled }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const { parties, rows, bRows, loading } = useBBillSources(token);
  const [pick, setPick] = useState("");
  // The line whose dozens box takes the cursor once it is drawn: the one just added (owner, 29 Dec 2026).
  const [focusLine, setFocusLine] = useState<string | null>(null);
  useEffect(() => {
    if (!focusLine) return;
    const box = document.querySelector<HTMLInputElement>(`input[aria-label="${CSS.escape(focusLine)}"]`);
    if (!box) return;
    box.focus();
    box.select();
    setFocusLine(null);
  }, [focusLine, lines]);
  const partyOptions = useMemo<SelectOption[]>(() => parties.map((p) => ({ id: p.id, label: p.partyName, sub: [p.partyCode, p.city].filter(Boolean).join(" · ") })), [parties]);
  const articleOptions = useMemo(() => bArticleOptions(rows, bRows), [rows, bRows]);
  const party = parties.find((p) => p.id === partyId) ?? null;

  const add = async (variantId: string) => {
    setPick("");
    const option = articleOptions.find((o) => o.productVariantId === variantId);
    if (!option) return;
    if (lines.some((line) => line.article === option.article && line.size === option.size)) {
      push("warning", copy.billing.bAlreadyTitle, copy.billing.bAlready(option.label));
      setFocusLine(`${copy.billing.dozens} ${option.article} ${option.size}`);
      return;
    }
    const variant = await api.getSaleableVariant(variantId).catch(() => null);
    const rate = variant?.bTypePrice && variant.bTypePrice > 0 ? variant.bTypePrice : 0;
    if (rate === 0) push("warning", copy.billing.missingRateTitle, copy.billing.bNoPrice(option.label));
    onAdd(withFigures({
      clientId: crypto.randomUUID(), productVariantId: variantId, article: option.article, size: option.size,
      priceType: "B_TYPE", normalRate: variant?.sellingPrice ?? null, bBaseRate: variant?.bTypeBasePrice ?? null, dznQty: 1, pairRate: rate, pairDisc: 0, discSource: "",
    }));
    setFocusLine(`${copy.billing.dozens} ${option.article} ${option.size}`);
  };

  const articleRef = useRef<HTMLInputElement | null>(null);
  // "/" goes to the article box, from a dozens or rate box too (owner, 29 Dec 2026).
  useSlashToSearch(articleRef, { fromNumberFields: true });
  const onBill = new Set(lines.map((line) => `${line.article}\u0000${line.size}`));
  const byId = new Map(articleOptions.map((option) => [option.id, option]));
  const renderArticle = (option: SelectOption) => {
    const row = byId.get(option.id);
    return row ? <BOptionRow option={row} onBill={onBill.has(`${row.article}\u0000${row.size}`)} /> : option.label;
  };
  return (
    <div className="b-bill-composer" data-testid="b-bill-composer">
      <span className="b-bill-tag" aria-hidden="true">B</span>
      <div className="b-bill-field b-bill-field--party">
        <label className="b-bill-label" htmlFor="b-bill-party"><span className="b-bill-step">1</span>{copy.billing.bParty}</label>
        <SearchSelect id="b-bill-party" label={copy.billing.bParty} hideLabel placeholder={copy.billing.bPartyPlaceholder} options={partyOptions} value={partyId}
          onChange={(id) => { const next = parties.find((p) => p.id === id); if (next) onPartyChange(next); }}
          loading={loading} disabled={disabled} emptyText={copy.billing.bNoMatch} autoFocus={!partyId}
          valueNote={party ? [party.partyCode, party.city].filter(Boolean).join(" · ") : undefined} />
      </div>
      <div className="b-bill-field b-bill-field--article">
        <label className="b-bill-label" htmlFor="b-bill-article"><span className="b-bill-step">2</span>{copy.billing.bArticle}</label>
        <SearchSelect id="b-bill-article" label={copy.billing.bArticle} hideLabel placeholder={partyId ? copy.billing.bArticlePlaceholder : copy.billing.bArticleNeedsParty} options={articleOptions} value={pick} inputRef={articleRef}
          onChange={(id) => void add(id)} loading={loading} disabled={disabled || !partyId} emptyText={articleOptions.length === 0 ? copy.billing.bNoArticles : copy.billing.bNoMatch} renderOption={renderArticle} />
        <span className="b-bill-hint">{copy.billing.bArticleHint}</span>
      </div>
    </div>
  );
};
