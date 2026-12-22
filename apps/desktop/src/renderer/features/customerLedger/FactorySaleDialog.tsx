import React from "react";
import { formatLedgerSaleNumber } from "@erp/domain";
import { SavedBillDialog } from "../billing/SavedBillDialog";
import { lineFromSavedItem } from "../billing/billLines";
import { PaymentTermBadge } from "../showroomBill/PaymentTermBadge";
import type { SaleVoucher } from "../../types/desktopApi";

// A factory sale voucher opened from the Customer Ledger, in the same window as a showroom bill. A sale voucher
// goes on the party's ledger, so it is a credit sale.

interface FactorySaleDialogProps {
  sale: SaleVoucher;
  onPrint: (sale: SaleVoucher) => void;
  /** Absent where the bill may only be read (a showroom computer). */
  onEdit?: () => void;
  onClose: () => void;
}

export const FactorySaleDialog: React.FC<FactorySaleDialogProps> = ({ sale, onPrint, onEdit, onClose }) => (
  <SavedBillDialog site="FACTORY" code={formatLedgerSaleNumber("FACTORY", sale.voucherNumber)} date={sale.voucherDate} buyer={sale.partyName}
    badges={<PaymentTermBadge onCredit />}
    lines={sale.lineItems.map(lineFromSavedItem)} bookNo={sale.bookNo} subParty={sale.subPartyNameUrdu || sale.subPartyName} remarks={sale.remarks}
    onPrint={() => onPrint(sale)} onEdit={onEdit} onClose={onClose} />
);
