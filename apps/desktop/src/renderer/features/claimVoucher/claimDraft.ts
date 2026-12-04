import { CLAIM_LINE_KIND, claimDescriptionProblem, claimLineAmountPaisa, claimLineProblem, describedClaimLine, typedRupeesToPaisa, type ClaimLineKind } from "@erp/domain";
import { copy } from "../../config/copy";

// THE CLAIM VOUCHER BEING WRITTEN (owner, 28 Nov 2026): lines as typed, and what each comes to. The figures come from the
// domain's one formula, (rate − less) × pairs (claimVoucher.ts in @erp/domain); the database checks every line again.
// A line is an article and its pairs, or (owner, 3 Dec 2026: "not necessary that claim is always of pairs") what was
// claimed in words and the amount.

const words = copy.claimVoucher;

/** One line as typed: rupees as text, so "550" and "550.50" are both what the person meant. */
export interface ClaimDraftLine {
  readonly key: string;
  readonly kind: ClaimLineKind;
  readonly articleSizeId: string;
  readonly pairs: string;
  readonly rate: string;
  readonly less: string;
  /** A described line's words and amount; empty on an article line. */
  readonly description: string;
  readonly amount: string;
}

/** A line ready to send: every figure in paisa. */
export type ClaimItemDraft =
  | { readonly articleSizeId: string; readonly pairs: number; readonly ratePaisa: number; readonly lessPaisa: number }
  | { readonly description: string; readonly amountPaisa: number };

export interface LineCheck {
  /** What the line comes to, once it is whole and right. */
  readonly amountPaisa: number | null;
  /** Why it is not right, in words; null while it is simply not finished. */
  readonly problem: string | null;
  readonly item: ClaimItemDraft | null;
}

export const newClaimLine = (kind: ClaimLineKind = CLAIM_LINE_KIND.PAIRS): ClaimDraftLine => ({
  key: crypto.randomUUID(), kind, articleSizeId: "", pairs: "", rate: "", less: "", description: "", amount: "",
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
  return { amountPaisa: claimLineAmountPaisa(claim), problem: null, item: { articleSizeId: line.articleSizeId, ...claim } };
};

/** A described line: the amount typed, or why it cannot be claimed. */
const checkDescribedLine = (line: ClaimDraftLine): LineCheck => {
  if (line.description.trim() === "" || line.amount.trim() === "") return unfinished;
  const amountPaisa = typedRupeesToPaisa(line.amount);
  if (amountPaisa === null) return { ...unfinished, problem: words.amountNotMoney };
  const problem = claimDescriptionProblem(line.description, amountPaisa);
  if (problem) return { ...unfinished, problem };
  return { amountPaisa: claimLineAmountPaisa(describedClaimLine(amountPaisa)), problem: null, item: { description: line.description.trim(), amountPaisa } };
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
}

/** The whole draft: each line, the total, and what still stands in the way of saving. */
export const checkClaimDraft = (partyId: string, lines: readonly ClaimDraftLine[]): DraftCheck => {
  const checks = lines.map(checkClaimLine);
  const items = checks.flatMap((check) => (check.item ? [check.item] : []));
  const totalPaisa = checks.reduce((sum, check) => sum + (check.amountPaisa ?? 0), 0);
  const started = lines.filter(isStarted);
  let blocker: string | null = null;
  if (!partyId) blocker = words.chooseCustomer;
  else if (checks.some((check) => check.problem)) blocker = words.fixLines;
  else if (items.length === 0 || items.length < started.length) blocker = words.finishLines;
  return { lines: checks, totalPaisa, items, blocker };
};
