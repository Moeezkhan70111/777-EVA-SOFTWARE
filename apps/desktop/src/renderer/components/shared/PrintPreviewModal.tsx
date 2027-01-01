import React, { useState } from "react";
import { printDocumentDirect, type PrintPageSize } from "../../platform/print";
import { Modal } from "./Modal";
import { StateView } from "./StateView";

// PRINT PREVIEW, INSIDE THE APP (owner, 15 Dec 2026, first for the Party Parcha; 17 Dec 2026 the Dana Stock Sheet too):
// the exact page that will print, shown as an A4 sheet, and one Print button that sends it straight to this computer's
// default printer: no print window, no dialog (printDocumentDirect). The page is shown in a sandboxed frame, so nothing
// in it can run; whoever builds the page escapes every text in it (R9).

export type PrintPreviewPage = { status: "loading" } | { status: "error"; message?: string } | { status: "ready"; html: string };

export interface PrintPreviewText {
  previewTitle: string;
  /** The frame's accessible name: what the page is. */
  previewLabel: string;
  previewLoading: string;
  previewFailed: string;
  print: string;
  printing: string;
  printFailed: (reason: string) => string;
}

interface PrintPreviewModalProps {
  page: PrintPreviewPage;
  pageSize: PrintPageSize;
  text: PrintPreviewText;
  subtitle?: string;
  /** The printer took the page. The caller says so and closes the preview. */
  onPrinted: () => void;
  onClose: () => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({ page, pageSize, text, subtitle, onPrinted, onClose }) => {
  const [printing, setPrinting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const print = async () => {
    if (page.status !== "ready") return;
    setPrinting(true);
    setProblem(null);
    const result = await printDocumentDirect(page.html, pageSize);
    setPrinting(false);
    if (result.printed) onPrinted();
    else setProblem(text.printFailed(result.reason));
  };

  const footer = (
    <button type="button" className="btn btn-primary" disabled={page.status !== "ready" || printing} onClick={() => void print()}>
      {printing ? text.printing : text.print}
    </button>
  );

  return (
    <Modal title={text.previewTitle} subtitle={subtitle} onClose={onClose} footer={footer} wide="xl" themed className="print-preview-modal">
      {problem && <p className="print-preview-warning" role="alert">⚠ {problem}</p>}
      {page.status === "loading" && <StateView kind="loading" message={text.previewLoading} />}
      {page.status === "error" && <StateView kind="error" message={page.message ?? text.previewFailed} />}
      {page.status === "ready" && (
        <div className="print-preview-stage">
          <iframe className="print-preview-sheet" title={text.previewLabel} srcDoc={page.html} sandbox="" />
        </div>
      )}
    </Modal>
  );
};
