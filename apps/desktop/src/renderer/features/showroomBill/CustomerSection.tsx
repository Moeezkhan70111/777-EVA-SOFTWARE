import React from "react";
import { copy } from "../../config/copy";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import type { ShowroomPartiesState } from "./useShowroomParties";

// WHO THE BILL IS FOR (owner, 20 Dec 2026: "a dropdown: first option walk-in customer, the rest ledger parties"). The
// first choice is a walk-in, whose name (required, owner 19 Dec 2026) and phone are typed in the boxes that then
// appear. Any other choice is a party PC1 ticked Showroom allowed: the bill goes on its ledger on credit, its name is
// the party's, and no boxes are needed.

export interface CustomerFields {
  /** "" for a walk-in, else the ledger party's id. */
  partyId: string;
  customerName: string;
  customerPhone: string;
}

export const WALK_IN = "";

interface CustomerSectionProps {
  fields: CustomerFields;
  parties: ShowroomPartiesState;
  onRetryParties: () => void;
  disabled: boolean;
  /** A saved bill: its buyer is fixed, so the picker is read only. */
  buyerLocked?: boolean;
  /** True once articles are picked and a walk-in's name is still empty: the box says why Save waits. */
  nameMissing?: boolean;
  onChange: (patch: Partial<CustomerFields>) => void;
}

const text = copy.showroomBill;

const optionsOf = (parties: ShowroomPartiesState, fields: CustomerFields): SearchableComboboxOption[] => {
  const walkIn: SearchableComboboxOption = { value: WALK_IN, label: text.walkIn };
  const listed = parties.status === "ready"
    ? parties.parties.map((party) => ({ value: party.id, label: party.partyName, detail: party.city ?? undefined, keywords: `${party.partyCode} ${party.partyNameUrdu}` }))
    : [];
  // A saved party bill whose party is no longer listed still shows its name.
  const missing = fields.partyId && !listed.some((option) => option.value === fields.partyId)
    ? [{ value: fields.partyId, label: fields.customerName || fields.partyId }]
    : [];
  return [walkIn, ...listed, ...missing];
};

/** The party's name as the picker shows it. */
export const buyerName = (parties: ShowroomPartiesState, fields: CustomerFields): string =>
  fields.customerName || optionsOf(parties, fields).find((option) => option.value === fields.partyId)?.label || "";

/** Why the list has no party, or could not be read: under the picker, in words. */
const PartiesNote: React.FC<{ parties: ShowroomPartiesState; onRetry: () => void }> = ({ parties, onRetry }) => {
  if (parties.status === "loading") return <p className="sr-field-note">{text.buyerLoading}</p>;
  if (parties.status === "error") {
    return (
      <p className="sr-field-error" role="alert">
        ⚠ {text.buyerFailed} <button type="button" className="sr-inline-link" onClick={onRetry}>{text.buyerRetry}</button>
      </p>
    );
  }
  return parties.parties.length === 0 ? <p className="sr-field-note">{text.noParties}</p> : null;
};

/** The walk-in's name (required) and phone (optional). */
const WalkInBoxes: React.FC<{ fields: CustomerFields; disabled: boolean; nameMissing: boolean; onChange: (patch: Partial<CustomerFields>) => void }> = ({ fields, disabled, nameMissing, onChange }) => (
  <>
    <div className="gp-field bill-field-wide" data-testid="showroom-customer-section">
      <label htmlFor="sr-customer-name" className="sr-required">{text.customerLabel}</label>
      <input id="sr-customer-name" className="form-input" type="text" placeholder={text.customerPlaceholder} maxLength={80} disabled={disabled} aria-required="true"
        aria-invalid={nameMissing} aria-describedby={nameMissing ? "sr-customer-name-error" : undefined}
        value={fields.customerName} onChange={(event) => onChange({ customerName: event.target.value })} />
      {nameMissing && <p id="sr-customer-name-error" className="sr-field-error" role="alert">⚠ {text.customerRequired}</p>}
    </div>
    <div className="gp-field">
      <label htmlFor="sr-customer-phone">{text.phoneLabel}</label>
      <input id="sr-customer-phone" className="form-input" type="tel" inputMode="tel" placeholder={text.customerOptional} maxLength={40} disabled={disabled}
        value={fields.customerPhone} onChange={(event) => onChange({ customerPhone: event.target.value })} />
    </div>
  </>
);

/** The picker, then a walk-in's boxes or the party's credit note, in the panel's field grid (.bill-fields). */
export const CustomerSection: React.FC<CustomerSectionProps> = ({ fields, parties, onRetryParties, disabled, buyerLocked = false, nameMissing = false, onChange }) => {
  const walkIn = fields.partyId === WALK_IN;
  return (
    <>
      <div className="gp-field bill-field-wide sr-buyer-field" data-testid="showroom-customer-picker">
        <label className="sr-required">{text.buyerLabel}</label>
        {buyerLocked || disabled ? (
          <input className="form-input" value={walkIn ? text.walkIn : buyerName(parties, fields)} aria-label={text.buyerLabel} disabled readOnly />
        ) : (
          <SearchableCombobox value={fields.partyId} options={optionsOf(parties, fields)} placeholder={text.walkIn} ariaLabel={text.buyerLabel}
            searchPlaceholder={text.buyerSearch} onChange={(partyId) => onChange({ partyId, customerName: "", customerPhone: "" })} />
        )}
        {!buyerLocked && <PartiesNote parties={parties} onRetry={onRetryParties} />}
        {!walkIn && <p className="sr-field-note sr-credit-note">{text.partyOnCredit(buyerName(parties, fields))}</p>}
      </div>
      {walkIn && <WalkInBoxes fields={fields} disabled={disabled} nameMissing={nameMissing} onChange={onChange} />}
    </>
  );
};
