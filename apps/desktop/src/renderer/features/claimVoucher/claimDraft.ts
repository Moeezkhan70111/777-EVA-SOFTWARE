import { claimLineAmountPaisa, claimLineProblem, typedRupeesToPaisa } from "@erp/domain";
import { copy } from "../../config/copy";

// THE CLAIM VOUCHER BEING WRITTEN (owner, 28 Nov 2026): lines as typed, and what each comes to. The figures come from the
// domain's one formula, (rate − less) × pairs (claimVoucher.ts in @erp/domain); the database checks every line again.

const words = copy.claimVoucher;

/** One line as typed: rupees as text, so "550" and "550.50" are both what the person meant. */
export interface ClaimDraftLine {
  readonly key: string;
  readonly articleSizeId: string;
  readonly pairs: string;
  readonly rate: string;
  readonly less: string;
}

/** A line ready to send: every figure in paisa. */
export interface ClaimItemDraft {
  readonly articleSizeId: string;
  readonly pairs: number;
  readonly ratePaisa: number;
  readonly lessPaisa: number;
}

export interface LineCheck {
  /** (rate − less) × pairs, once the line is whole and right. */
  readonly amountPaisa: number | null;
  /** Why it is not right, in words; null while it is simply not finished. */
  readonly problem: string | null;
  readonly item: ClaimItemDraft | null;
}

export const newClaimLine = (): ClaimDraftLine => ({ key: crypto.randomUUID(), articleSizeId: "", pairs: "", rate: "", less: "" });

const unfinished: LineCheck = { amountPaisa: null, problem: null, item: null };

/** What one line comes to, or why it cannot be claimed. */
export const checkClaimLine = (line: ClaimDraftLine): LineCheck => {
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
  const started = lines.filter((line) => line.articleSizeId || line.pairs.trim() !== "");
  let blocker: string | null = null;
  if (!partyId) blocker = words.chooseCustomer;
  else if (checks.some((check) => check.problem)) blocker = words.fixLines;
  else if (items.length === 0 || items.length < started.length) blocker = words.finishLines;
  return { lines: checks, totalPaisa, items, blocker };
};
