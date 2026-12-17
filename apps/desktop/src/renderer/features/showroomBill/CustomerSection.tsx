import React from "react";
import { copy } from "../../config/copy";

// Who the showroom gatepass is for, in the factory's party section's place and look (PartySection.tsx): the walk-in's
// name and phone, both optional, and the remarks line. No party, no balance: the showroom sells for cash.

export interface CustomerFields {
  customerName: string;
  customerPhone: string;
  remarks: string;
}

interface CustomerSectionProps {
  fields: CustomerFields;
  onChange: (patch: Partial<CustomerFields>) => void;
}

const text = copy.showroomBill;

export const CustomerSection: React.FC<CustomerSectionProps> = ({ fields, onChange }) => (
  <section className="card gp-card gp-section" data-testid="showroom-customer-section">
    <h2 className="gp-section-title">{text.customerSection}</h2>
    <div className="gp-transport">
      <span className="gp-transport-label">{text.customerOptional}</span>
      <input className="form-input" type="text" aria-label={text.customerLabel} placeholder={text.customerPlaceholder} maxLength={120}
        value={fields.customerName} onChange={(event) => onChange({ customerName: event.target.value })} autoFocus />
      <input className="form-input" type="tel" aria-label={text.phoneLabel} placeholder={text.phonePlaceholder} maxLength={40}
        value={fields.customerPhone} onChange={(event) => onChange({ customerPhone: event.target.value })} />
      <input className="form-input gp-transport-remarks" type="text" aria-label={copy.columns.remarks} placeholder={copy.columns.remarks} maxLength={240}
        value={fields.remarks} onChange={(event) => onChange({ remarks: event.target.value })} />
    </div>
  </section>
);
