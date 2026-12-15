import React, { useEffect, useState } from "react";
import { Modal } from "../../components/shared/Modal";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { loadLogoDataUrl, printDocumentDirect } from "../../platform/print";
import { useOptionalNotifications } from "../../state/NotificationsContext";
import { formatDateTime } from "../../utils/dates";
import { PARCHA_PAGE_SIZE, partyParchaHtml } from "./partyParchaReport";
import type { ParchaDownloadInput } from "./usePartyParchaDownloads";

// PRINT PREVIEW, INSIDE THE APP (owner, 15 Dec 2026: "give print preview in app, don't open window printer"): the exact
// page that will print, shown as an A4 sheet, and one Print button that sends it straight to this computer's default
// printer: no print window, no dialog (printDocumentDirect). The page is shown in a sandboxed frame, so nothing in it
// can run; every text in it is escaped by partyParchaHtml (R9).

const text = copy.partyParcha;

type PreviewState = { status: "loading" } | { status: "error" } | { status: "ready"; html: string };

interface ParchaPrintPreviewProps {
  input: ParchaDownloadInput;
  onClose: () => void;
}

/** The page, built once with the letterhead's logo. */
function usePreviewPage(input: ParchaDownloadInput): PreviewState {
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  useEffect(() => {
    let current = true;
    loadLogoDataUrl()
      .then((logoDataUrl) => { if (current) setState({ status: "ready", html: partyParchaHtml({ ...input, logoDataUrl, printedAt: formatDateTime(new Date()) }) }); })
      .catch(() => { if (current) setState({ status: "error" }); });
    return () => { current = false; };
  }, [input]);
  return state;
}

export const ParchaPrintPreview: React.FC<ParchaPrintPreviewProps> = ({ input, onClose }) => {
  const page = usePreviewPage(input);
  const notices = useOptionalNotifications();
  const [printing, setPrinting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const print = async () => {
    if (page.status !== "ready") return;
    setPrinting(true);
    setProblem(null);
    const result = await printDocumentDirect(page.html, PARCHA_PAGE_SIZE);
    setPrinting(false);
    if (!result.printed) { setProblem(text.printFailed(result.reason)); return; }
    notices?.push("success", text.printedTitle, input.customerName);
    onClose();
  };

  const footer = (
    <button type="button" className="btn btn-primary" disabled={page.status !== "ready" || printing} onClick={() => void print()}>
      {printing ? text.printing : text.print}
    </button>
  );

  return (
    <Modal title={text.previewTitle} subtitle={input.customerName} onClose={onClose} footer={footer} wide="xl" themed className="pp-preview-modal">
      {problem && <p className="pp-warning" role="alert">⚠ {problem}</p>}
      {page.status === "loading" && <StateView kind="loading" message={text.previewLoading} />}
      {page.status === "error" && <StateView kind="error" message={text.previewFailed} />}
      {page.status === "ready" && (
        <div className="pp-preview-stage">
          <iframe className="pp-preview-sheet" title={text.previewLabel} srcDoc={page.html} sandbox="" />
        </div>
      )}
    </Modal>
  );
};
