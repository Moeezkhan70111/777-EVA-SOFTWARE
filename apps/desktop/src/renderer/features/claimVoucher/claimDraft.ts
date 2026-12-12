import { CLAIM_LINE_KIND, claimDescriptionProblem, claimLineAmountPaisa, claimLineProblem, describedClaimLine, fromPaisa, typedRupeesToPaisa, type ClaimLineKind } from "@erp/domain";
import { copy } from "../../config/copy";
import type { ClaimVoucher } from "../../types/desktopApi";

// THE CLAIM VOUCHER BEING WRITTEN (owner, 28 Nov 2026): lines as typed, and what each comes to. The figures come from the
// domain's one formula, (rate − less) × pairs (claimVoucher.ts in @erp/domain); the database checks every line again.
// A line is an article and its pairs, or (owner, 3 Dec 2026: "not necessary that claim is always of pairs") what was
// claimed in words and the amount. Each line names its customer (owner, 9 Dec 2026: several customers on one claim).

const words = copy.claimVoucher;

/** Which way Previous / Next walks the claims (owner, 9 Dec 2026). */
export const CLAIM_STEP = { PREVIOUS: "previous", NEXT: "next" } as const;
export type ClaimStep = (typeof CLAIM_STEP)[keyof typeof CLAIM_STEP];

/** One line as typed: rupees as text, so "550" and "550.50" are both what the person meant. */
export interface ClaimDraftLine {
  readonly key: string;
  readonly kind: ClaimLineKind;
  /** The customer this line is for. */
  readonly partyId: string;
  readonly articleSizeId: string;
  readonly pairs: string;
  readonly rate: string;
  readonly less: string;
  /** A described line's words and amount; empty on an article line. */
  readonly description: string;
  readonly amount: string;
}

/** A line ready to send: its customer, and every figure in paisa. */
export type ClaimItemDraft =
  | { readonly partyId: string; readonly articleSizeId: string; readonly pairs: number; readonly ratePaisa: number; readonly lessPaisa: number }
  | { readonly partyId: string; readonly description: string; readonly amountPaisa: number };

export interface LineCheck {
  /** What the line comes to, once it is whole and right. */
  readonly amountPaisa: number | null;
  /** Why it is not right, in words; null while it is simply not finished. */
  readonly problem: string | null;
  readonly item: ClaimItemDraft | null;
}

export const newClaimLine = (kind: ClaimLineKind = CLAIM_LINE_KIND.PAIRS, partyId = ""): ClaimDraftLine => ({
  key: crypto.randomUUID(), kind, partyId, articleSizeId: "", pairs: "", rate: "", less: "", description: "", amount: "",
});

const rupeesText = (paisa: number): string => String(fromPaisa(paisa));

/** A saved claim's lines, as they are typed again for an edit. */
export const draftLinesOf = (claim: ClaimVoucher): ClaimDraftLine[] =>
  claim.items.map((item) =>
    item.description
      ? { ...newClaimLine(CLAIM_LINE_KIND.DESCRIPTION, item.partyId), description: item.description, amount: rupeesText(item.amountPaisa) }
      : {
          ...newClaimLine(CLAIM_LINE_KIND.PAIRS, item.partyId), articleSizeId: item.articleSizeId ?? "", pairs: String(item.pairs),
          rate: rupeesText(item.ratePaisa), less: item.lessPaisa > 0 ? rupeesText(item.lessPaisa) : "",
        });

const unfinished: LineCheck = { amountPaisa: null, problem: null, item: null };

/** An article line: (rate − less) × pairs, or why it cannot be claimed. */
const checkArticleLine = (line: ClaimDraftLine): LineCheck => {
  if (!line.articleSizeId || line.pairs.trim() === "") return unfinished;
  const ratePaisa = typedRupeesToPaisa(line.rate);
  if (ratePaisa === null) return { ...unfinished, problem: words.rateNotMoney };
  const lessPaisa = line.less.trim() === "" ? 0 : typedRupeesToPaisa(line.less);
  if (lessPaisa === null) return { ...unfinished, problem: words.lessNotMoney };
  const claim = { pairs: Number(line.pairs.trim()), ratePaisa, lessPaisa };
  const problem = claimLineProblem(claim);
  if (problem) return { ...unfinished, problem };
  return { amountPaisa: claimLineAmountPaisa(claim), problem: null, item: { partyId: line.partyId, articleSizeId: line.articleSizeId, ...claim } };
};

/** A described line: the amount typed, or why it cannot be claimed. */
const checkDescribedLine = (line: ClaimDraftLine): LineCheck => {
  if (line.description.trim() === "" || line.amount.trim() === "") return unfinished;
  const amountPaisa = typedRupeesToPaisa(line.amount);
  if (amountPaisa === null) return { ...unfinished, problem: words.amountNotMoney };
  const problem = claimDescriptionProblem(line.description, amountPaisa);
  if (problem) return { ...unfinished, problem };
  return { amountPaisa: claimLineAmountPaisa(describedClaimLine(amountPaisa)), problem: null, item: { partyId: line.partyId, description: line.description.trim(), amountPaisa } };
};

/** What one line comes to, or why it cannot be claimed. */
export const checkClaimLine = (line: ClaimDraftLine): LineCheck =>
  line.kind === CLAIM_LINE_KIND.DESCRIPTION ? checkDescribedLine(line) : checkArticleLine(line);

/** A line someone has begun to fill in. */
const isStarted = (line: ClaimDraftLine): boolean =>
  Boolean(line.articleSizeId) || [line.pairs, line.description, line.amount].some((text) => text.trim() !== "");

export interface DraftCheck {
  readonly lines: readonly LineCheck[];
  readonly totalPaisa: number;
  readonly items: readonly ClaimItemDraft[];
  /** Why Save cannot be pressed yet, in words, or null. */
  readonly blocker: string | null;
  /** Something has been typed on some line: stepping to another claim would lose it. */
  readonly started: boolean;
}

/** The whole draft: each line, the total, and what still stands in the way of saving. */
export const checkClaimDraft = (lines: readonly ClaimDraftLine[]): DraftCheck => {
  const checks = lines.map(checkClaimLine);
  const items = checks.flatMap((check) => (check.item ? [check.item] : []));
  const totalPaisa = checks.reduce((sum, check) => sum + (check.amountPaisa ?? 0), 0);
  const started = lines.filter(isStarted);
  let blocker: string | null = null;
  if (lines.every((line) => !line.partyId) || started.some((line) => !line.partyId)) blocker = words.chooseCustomer;
  else if (checks.some((check) => check.problem)) blocker = words.fixLines;
  else if (items.length === 0 || items.length < started.length) blocker = words.finishLines;
  return { lines: checks, totalPaisa, items, blocker, started: started.length > 0 };
};
