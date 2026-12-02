import React from "react";
import type { ProductionDayView } from "@erp/domain";
import { PdfDownloadButton } from "../../components/shared/PdfDownloadButton";
import { copy } from "../../config/copy";
import type { ProductionPdf } from "./useProductionPdf";

// One "Download PDF" button, for the whole day (machineName null) or one machine of it. Shared by the Daily
// Production page and the Manual Production page (R1), drawn by the shared PdfDownloadButton. While one PDF is being
// made, every button waits. A machine's button says which machine to a screen reader.

const text = copy.productionReport;

interface ProductionPdfButtonProps {
  day: ProductionDayView;
  machineName: string | null;
  pdf: ProductionPdf;
  /** "btn-secondary" beside other controls; "btn-ghost btn-sm" inside a section heading. */
  className?: string;
}

export const ProductionPdfButton: React.FC<ProductionPdfButtonProps> = ({ day, machineName, pdf, className }) => (
  <PdfDownloadButton label={text.downloadDay} ariaLabel={machineName === null ? undefined : text.downloadMachine(machineName)}
    busy={pdf.making === (machineName ?? "")} disabled={pdf.making !== null || day.totalCartons === 0}
    onClick={() => void pdf.download(day, machineName)} className={className} />
);
