import { copy } from "../config/copy";
import { escapeHtml as e } from "./html";

// THE COMPANY'S LETTERHEAD ON PAPER, one for every print-out that carries it (R1): the sale voucher (the bill) and the
// cash voucher (30 Nov 2026). The logo on the left (the company's name in words when there is no logo), the address
// and the phones on the right, a navy rule under them:
//
//   [777 logo]     ⌖  Javed Nager, Misra'n wala Sua,  │ ☏  +92 320 3033331
//                     Near AL-Mashoor Chamma Hotel,   │    +92 303 0776776
//                     Sheikhupura.                    │    +92 321 4205286
//   ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//
// Standalone HTML in its own print window, so its colours are literals here, as in every print-out.

/** A map pin and a telephone instead of the words "Address" and "Contact #" (owner, 26 Nov 2026); the words stay for a reader. */
const PIN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
const PHONE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>`;

/** The letterhead's styles, set inside each print-out's own <style>. */
export const LETTERHEAD_CSS = `
  .letterhead { display: flex; justify-content: space-between; align-items: center; gap: 32px; padding: 4px 0 18px; border-bottom: 3px solid #17365d; }
  .letterhead img { height: 76px; width: auto; }
  .brand-text { font-size: 22px; font-weight: 900; letter-spacing: .04em; color: #17365d; }
  .brand-text small { display: block; font-size: 10px; font-weight: 700; letter-spacing: .14em; color: #5e6e8a; }
  .company { display: grid; grid-template-columns: repeat(4, auto); align-items: start; column-gap: 10px; margin: 0; font-style: normal; font-size: 13px; line-height: 1.5; color: #14213d; }
  .company dt { padding-top: 1px; color: #17365d; }
  .company dt svg { display: block; width: 18px; height: 18px; }
  .company dt:nth-of-type(2) { margin-left: 14px; padding-left: 16px; border-left: 1px solid #c9d3e3; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .company dd { margin: 0; }
  .company dd span { display: block; }
  .company .phones { font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: .01em; }
`;

/** The letterhead: the logo (or the company's name), the address and the phones. */
export const letterheadHtml = (logoDataUrl?: string | null): string => {
  const words = copy.saleVoucherPrint;
  const brand = logoDataUrl
    ? `<img src="${logoDataUrl}" alt="${e(copy.app.brandLine)}" />`
    : `<div class="brand-text">${e(copy.app.brandLine)}<small>${e(copy.app.brandSub)}</small></div>`;
  return `<div class="letterhead">
      ${brand}
      <dl class="company">
        <dt>${PIN_ICON}<span class="sr-only">${e(words.addressLabel)}</span></dt><dd>${copy.app.addressLines.map((line) => `<span>${e(line)}</span>`).join("")}</dd>
        <dt>${PHONE_ICON}<span class="sr-only">${e(words.contactLabel)}</span></dt><dd class="phones">${copy.app.phones.map((phone) => `<span>${e(phone)}</span>`).join("")}</dd>
      </dl>
    </div>`;
};
