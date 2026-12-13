import React, { useMemo } from "react";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import type { Party } from "../../types/desktopApi";

// Who the ledger is for: the shared party picker (R1), and the chosen supplier's phone and city underneath.

const text = copy.supplierLedger;
const ACTIVE = "ACTIVE";

const optionOf = (party: Party): SearchableComboboxOption => ({
  value: party.id,
  label: party.partyName,
  detail: [party.city, party.mobileNumber].filter(Boolean).join(" · ") || undefined,
  keywords: party.partyCode,
  badge: party.status === ACTIVE ? undefined : copy.customerLedger.inactive,
});

interface SupplierCardProps {
  suppliers: readonly Party[];
  value: string;
  onChange: (partyId: string) => void;
}

export const SupplierCard: React.FC<SupplierCardProps> = ({ suppliers, value, onChange }) => {
  const options = useMemo(() => suppliers.map(optionOf), [suppliers]);
  const party = suppliers.find((item) => item.id === value);
  return (
    <section className="cl-customer card" aria-label={text.supplier}>
      <label className="mpr-field cl-customer-field">
        <span className="input-label">{text.supplier}</span>
        <SearchableCombobox ariaLabel={text.supplier} placeholder={text.supplierPlaceholder} searchPlaceholder={text.supplierSearch}
          emptyLabel={text.noSuppliers} value={value} options={options} onChange={onChange} />
      </label>
      {party ? (
        <dl className="sl-contact">
          <div><dt>☎</dt><dd>{party.mobileNumber || party.phoneNumber || text.noPhone}</dd></div>
          <div><dt>⌖</dt><dd>{party.city || party.address || text.noCity}</dd></div>
        </dl>
      ) : null}
    </section>
  );
};
