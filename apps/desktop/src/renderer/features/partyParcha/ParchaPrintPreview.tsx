import React, { useEffect, useState } from "react";
import { PrintPreviewModal, type PrintPreviewPage } from "../../components/shared/PrintPreviewModal";
import { copy } from "../../config/copy";
import { loadLogoDataUrl } from "../../platform/print";
import { useOptionalNotifications } from "../../state/NotificationsContext";
import { formatDateTime } from "../../utils/dates";
import { PARCHA_PAGE_SIZE, partyParchaHtml } from "./partyParchaReport";
import type { ParchaDownloadInput } from "./usePartyParchaDownloads";

// The Party Parcha's print preview (owner, 15 Dec 2026: "give print preview in app, don't open window printer"): the
// shared in-app preview (PrintPreviewModal) showing the parcha, which partyParchaHtml escapes (R9).

const text = copy.partyParcha;

interface ParchaPrintPreviewProps {
  input: ParchaDownloadInput;
  onClose: () => void;
}

/** The page, built once with the letterhead's logo. */
function usePreviewPage(input: ParchaDownloadInput): PrintPreviewPage {
  const [state, setState] = useState<PrintPreviewPage>({ status: "loading" });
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
  const printed = () => {
    notices?.push("success", text.printedTitle, input.customerName);
    onClose();
  };
  return <PrintPreviewModal page={page} pageSize={PARCHA_PAGE_SIZE} text={text} subtitle={input.customerName} onPrinted={printed} onClose={onClose} />;
};
