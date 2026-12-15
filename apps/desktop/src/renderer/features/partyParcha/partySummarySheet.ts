import { fromPaisa } from "@erp/domain";
import { copy } from "../../config/copy";
import type { CsvSheet, CsvValue } from "../../utils/exportFile";
import type { PartySummary } from "./partySummary";
import { summaryLines, type SummaryLine } from "./partySummaryLines";

// The Party Parcha as a spreadsheet: the summary lines (partySummaryLines, the PDF's same lines), then the period's
// bills. Amounts stay numbers in rupees and dates YYYY-MM-DD. No cell starts with + − or =: Excel would read it as a
// formula, so the signs are left to the order of the lines.
//
//   Line              | Qty (Dzn) | Less / Dzn | Amount (Rs.)
//   Previous balance  |           |            | 1255480
//   Less              |           |            | 403200
//       EVR Gents     | 672       | 600        | 403200
//   Net balance       |           |            | 2726063
//
//   Bills
//   # | Date | Bill No. | Qty (Dzn) | Amount (Rs.)

const text = copy.partyParcha;
const INDENT = "    ";

export interface PartyParchaSheetInput {
  customerName: string;
  fromDate: string;
  toDate: string;
  printedAt: string;
  summary: PartySummary;
}

function lineRows(item: SummaryLine): CsvValue[][] {
  const rows: CsvValue[][] = [[item.label, "", "", fromPaisa(item.paisa)]];
  for (const less of item.less ?? []) rows.push([`${INDENT}${less.group || text.noGroup}`, less.dozens, fromPaisa(less.perDozenPaisa), fromPaisa(less.amountPaisa)]);
  return rows;
}

function billRows(summary: PartySummary): CsvValue[][] {
  const bills = summary.bills.map((bill, index): CsvValue[] => [index + 1, bill.date, bill.billNumber, bill.dozens, fromPaisa(bill.amountPaisa)]);
  return [
    [text.billsTitle],
    ["#", text.date, text.billNo, text.dozens, text.amountRs],
    ...(bills.length ? bills : [[text.noBills]]),
    [text.total(summary.bills.length), "", "", summary.billDozens, fromPaisa(summary.billPaisa)],
  ];
}

export function partyParchaSheet(input: PartyParchaSheetInput): CsvSheet {
  const { summary } = input;
  return {
    preamble: [`${text.reportTitle} — ${input.customerName}`, `${text.reportPeriod}: ${input.fromDate} to ${input.toDate}`, text.printed(input.printedAt)],
    headers: [text.line, text.dozens, text.lessPerDozen, text.amountRs],
    rows: [
      ...summaryLines(summary).flatMap(lineRows),
      ...(summary.reconciles ? [] : [[text.notReconciled]]),
      [],
      ...billRows(summary),
    ],
  };
}
