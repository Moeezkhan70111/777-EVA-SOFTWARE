import { fromPaisa } from "@erp/domain";
import { formatMoney } from "../app/format";
import { copy } from "../config/copy";
import type { ClaimItem, ClaimVoucher } from "../types/desktopApi";
import { escapeHtml as e } from "./html";
import { renderVoucherPrintPage } from "./cashVoucherPrint";
import { A5_PAGE_SIZE, loadLogoDataUrl, printDocumentDirect, type PrintDirectResult } from "../platform/print";

// THE PRINTED CLAIM VOUCHER (owner, 18 Dec 2026): the cash voucher's A5 portrait page (renderVoucherPrintPage), sent
// straight to the default printer. Every line names its customer. The less is never printed (owner, 28 Nov 2026: it is
// confidential): an article line shows its pairs, what each pair is claimed at (rate less the less) and the claim.

const text = copy.claimVoucherPrint;
const rs = (paisa: number): string => formatMoney(fromPaisa(paisa));

const rowHtml = (item: ClaimItem, index: number): string => {
  const claimed = item.description ? e(item.description) : `${e(item.article)} · ${e(item.size)}`;
  const pairs = item.description ? "" : e(item.pairs);
  const perPair = item.description ? "" : e(rs(item.ratePaisa - item.lessPaisa));
  return `<tr><td class="no">${index + 1}</td><td class="party">${e(item.partyName)}</td><td>${claimed}</td>`
    + `<td class="num">${pairs}</td><td class="num">${perPair}</td><td class="num">${e(rs(item.amountPaisa))}</td></tr>`;
};

export const renderClaimVoucherPrintHtml = (claim: ClaimVoucher, options: { logoDataUrl?: string | null } = {}): string => {
  const cols = text.columns;
  const tableHtml = `
      <thead><tr><th class="no">#</th><th class="party">${e(cols.customer)}</th><th>${e(cols.claimed)}</th><th class="num">${e(cols.pairs)}</th><th class="num">${e(cols.perPair)}</th><th class="num">${e(cols.amount)}</th></tr></thead>
      <tbody>${claim.items.map(rowHtml).join("")}</tbody>
      <tfoot><tr><td colspan="5" class="label">${e(text.total)}</td><td class="num">${e(rs(claim.totalPaisa))}</td></tr></tfoot>`;
  return renderVoucherPrintPage({ docTitle: text.docTitle(claim.voucherNumber), title: text.title, voucherNumber: claim.voucherNumber,
    voucherDate: claim.voucherDate, tableHtml, remarks: claim.remarks, logoDataUrl: options.logoDataUrl });
};

/** Prints the claim straight on this computer's default printer, A5 portrait: no window, no dialog. */
export const printClaimVoucher = async (claim: ClaimVoucher): Promise<PrintDirectResult> =>
  printDocumentDirect(renderClaimVoucherPrintHtml(claim, { logoDataUrl: await loadLogoDataUrl() }), A5_PAGE_SIZE);
