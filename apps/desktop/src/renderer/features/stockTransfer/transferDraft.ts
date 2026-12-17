import { compareSizes } from "@erp/domain";
import { copy } from "../../config/copy";
import type { AdjustmentChoice } from "../stockAdjustment/stockAdjustmentReply";
import type { StockTransferLineDraft } from "../../types/desktopApi";
import { typedCartons } from "./stockTransferRules";
import type { Transfer } from "./stockTransferReply";

// THE TRANSFER BEING WRITTEN, before it is sent. Plain functions, so the form only renders (R13). Dozens on screen,
// whole cartons underneath, as on Stock Adjustment. The main process checks every line again when it sends, and
// refuses a line the store does not hold.

const text = copy.stockTransfer;

export interface DraftLine {
  /** articleSizeId|colour: one line per colour of one size. */
  readonly key: string;
  readonly articleSizeId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
  /** The Product List's rate per pair, in paisa, when the grid read one: the showroom's cash bill shows amounts by it. */
  readonly ratePaisa?: number | null;
}

export const lineKey = (articleSizeId: string, color: string): string => `${articleSizeId}|${color}`;

/** The lines a sent transfer has now: what an edit starts from. */
export const linesOfTransfer = (transfer: Transfer): DraftLine[] =>
  transfer.lines.map((line) => ({
    key: lineKey(line.articleSizeId, line.color),
    articleSizeId: line.articleSizeId,
    article: line.article,
    size: line.size,
    color: line.color,
    cartons: line.cartonsSent,
  }));

export interface GridRead {
  readonly lines: readonly DraftLine[];
  /** The problem with each typed cell, by lineKey. */
  readonly problems: ReadonlyMap<string, string>;
}

/** The typed cells of one article: the lines they make, and what is wrong with any of them. Empty cells are left out. */
export function readGrid(article: string, choices: readonly AdjustmentChoice[], typed: Readonly<Record<string, string>>): GridRead {
  const lines: DraftLine[] = [];
  const problems = new Map<string, string>();
  const ordered = [...choices].sort((a, b) => a.color.localeCompare(b.color) || compareSizes(a.size, b.size));
  for (const choice of ordered) {
    const key = lineKey(choice.articleSizeId, choice.color);
    const raw = typed[key] ?? "";
    if (raw.trim() === "" || choice.colorMissing) continue;
    const read = typedCartons(raw, false);
    if (!read.ok) problems.set(key, read.reason);
    else lines.push({ key, articleSizeId: choice.articleSizeId, article, size: choice.size, color: choice.color, cartons: read.cartons, ratePaisa: choice.ratePaisa ?? null });
  }
  return { lines, problems };
}

/** New lines replace the same colour and size already on the transfer, in place; the rest go at the end. */
export function mergeLines(lines: readonly DraftLine[], added: readonly DraftLine[]): DraftLine[] {
  const byKey = new Map(added.map((line) => [line.key, line]));
  const kept = lines.map((line) => byKey.get(line.key) ?? line);
  return [...kept, ...added.filter((line) => !lines.some((existing) => existing.key === line.key))];
}

export const totalCartons = (lines: readonly DraftLine[]): number => lines.reduce((sum, line) => sum + line.cartons, 0);

/** Why the transfer cannot be sent yet, or null. */
export const draftProblem = (lines: readonly DraftLine[]): string | null => (lines.length === 0 ? text.noLines : null);

/** The lines as the main process takes them. */
export const linesToSend = (lines: readonly DraftLine[]): StockTransferLineDraft[] =>
  lines.map(({ articleSizeId, color, cartons }) => ({ articleSizeId, color, cartons }));
