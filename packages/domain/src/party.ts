export type PartyType = 'CUSTOMER' | 'SUPPLIER' | 'CONTRACTOR' | 'DISTRIBUTOR' | 'DEALER' | 'TRANSPORTER';

/** Every party type, for checking one that arrives from outside. */
export const PARTY_TYPES: readonly PartyType[] = ['CUSTOMER', 'SUPPLIER', 'CONTRACTOR', 'DISTRIBUTOR', 'DEALER', 'TRANSPORTER'];

/** The party type a machine's two contractors must have (machine contractor, packing contractor). */
export const CONTRACTOR_PARTY_TYPE: PartyType = 'CONTRACTOR';

/**
 * Who a packet may be moved out TO on Move Out: contractors (owner, 22 Dec 2026). From 0.3.6 to 22 Dec 2026 suppliers
 * were offered too; a packet going back to its supplier is now Return Move Out (RAW_MATERIAL_SUPPLIER_RETURN_PARTY_TYPES).
 * One list, read by the use case that enforces it and the screen that offers it.
 */
export const RAW_MATERIAL_ISSUE_PARTY_TYPES: readonly PartyType[] = [CONTRACTOR_PARTY_TYPE];

/**
 * Who a packet may be sent back TO on Return Move Out (owner, 22 Dec 2026): its supplier. Only the movement is recorded:
 * no supplier bill, no ledger line, no Machine Program is counted.
 */
export const RAW_MATERIAL_SUPPLIER_RETURN_PARTY_TYPES: readonly PartyType[] = ['SUPPLIER'];

export const isRawMaterialSupplierReturnPartyType = (partyType: string): boolean =>
  (RAW_MATERIAL_SUPPLIER_RETURN_PARTY_TYPES as readonly string[]).includes(partyType);

/** A Move Out session is a run to contractors (ISSUE) or back to a supplier (SUPPLIER_RETURN), kept on the session row (local 140). */
export const ISSUE_SESSION_KIND = { ISSUE: "ISSUE", SUPPLIER_RETURN: "SUPPLIER_RETURN" } as const;
export type IssueSessionKind = (typeof ISSUE_SESSION_KIND)[keyof typeof ISSUE_SESSION_KIND];

export const isIssueSessionKind = (value: unknown): value is IssueSessionKind =>
  value === ISSUE_SESSION_KIND.ISSUE || value === ISSUE_SESSION_KIND.SUPPLIER_RETURN;

/** Who a Move Out session of this kind may send to. */
export const issueSessionPartyTypes = (kind: IssueSessionKind): readonly PartyType[] =>
  kind === ISSUE_SESSION_KIND.SUPPLIER_RETURN ? RAW_MATERIAL_SUPPLIER_RETURN_PARTY_TYPES : RAW_MATERIAL_ISSUE_PARTY_TYPES;

/**
 * A by-hand voucher is a plain move or a return (owner, 22 Dec 2026), told apart by its party, so no column is needed:
 *
 *   IN   MOVE    from a supplier (Move In by hand)          IN   RETURN  from a contractor (Return Move In by hand)
 *   OUT  MOVE    to a contractor (Move Out by hand)         OUT  RETURN  to a supplier (Return Move Out by hand)
 *
 * Every one only moves stock. A by-hand move in from a supplier is the only one that waits for a supplier bill.
 */
export const STORE_PURPOSE = { MOVE: "MOVE", RETURN: "RETURN" } as const;
export type StorePurpose = (typeof STORE_PURPOSE)[keyof typeof STORE_PURPOSE];

export const isStorePurpose = (value: unknown): value is StorePurpose => value === STORE_PURPOSE.MOVE || value === STORE_PURPOSE.RETURN;

/** The parties a by-hand voucher of this direction ("IN" | "OUT") and purpose names. */
export const handVoucherPartyTypes = (direction: "IN" | "OUT", purpose: StorePurpose): readonly PartyType[] => {
  const fromSupplier = (direction === "IN") === (purpose === STORE_PURPOSE.MOVE);
  return fromSupplier ? ['SUPPLIER'] : [CONTRACTOR_PARTY_TYPE];
};

/** Any party a by-hand voucher may name, either way and for either purpose: a supplier or a contractor. */
export const isHandVoucherPartyType = (partyType: string): boolean => partyType === 'SUPPLIER' || partyType === CONTRACTOR_PARTY_TYPE;

export const isRawMaterialIssuePartyType = (partyType: string): boolean =>
  (RAW_MATERIAL_ISSUE_PARTY_TYPES as readonly string[]).includes(partyType);

/**
 * Who raw material may be RECEIVED from — a Move In session, a by-hand move in, and the parties
 * labels are printed for: suppliers only (owner, 6 Nov 2026; contractors too from 0.4.1). One
 * list for all three, because a packet is received only into a session for the party its label
 * names: a party labels cannot be printed for could never receive anything.
 *
 * Material a contractor brings back FROM A MACHINE PROGRAM is still Return Upper, inside the
 * program, so the program's reconciliation sees it. Receiving it here instead would count it as a
 * new delivery and leave the program short.
 */
export const RAW_MATERIAL_RECEIPT_PARTY_TYPES: readonly PartyType[] = ['SUPPLIER'];

/**
 * Who a packet may be RETURNED from on the Store page's Return (owner, 21 Dec 2026): the contractor it was moved out
 * to. The packet keeps its supplier for ever; the return only says which contractor it came back from, and the next
 * Move Out may go to any contractor.
 */
export const RAW_MATERIAL_RETURN_PARTY_TYPES: readonly PartyType[] = [CONTRACTOR_PARTY_TYPE];

export const isRawMaterialReturnPartyType = (partyType: string): boolean =>
  (RAW_MATERIAL_RETURN_PARTY_TYPES as readonly string[]).includes(partyType);

/**
 * A receiving session is a supplier's DELIVERY or a contractor's RETURN, told apart by its party's type: the two lists
 * never share a type, so no column is needed and an old session reads as the delivery it was.
 */
export const RECEIVING_SESSION_KIND = { DELIVERY: "DELIVERY", RETURN: "RETURN" } as const;
export type ReceivingSessionKind = (typeof RECEIVING_SESSION_KIND)[keyof typeof RECEIVING_SESSION_KIND];

export const receivingSessionKindOf = (partyType: string): ReceivingSessionKind | null => {
  if (isRawMaterialReturnPartyType(partyType)) return RECEIVING_SESSION_KIND.RETURN;
  if (isRawMaterialReceiptPartyType(partyType)) return RECEIVING_SESSION_KIND.DELIVERY;
  return null;
};

/** The party types of one kind of receiving session, for SQL: 'SUPPLIER' or 'CONTRACTOR'. */
export const receivingSessionPartyTypes = (kind: ReceivingSessionKind): readonly PartyType[] =>
  kind === RECEIVING_SESSION_KIND.RETURN ? RAW_MATERIAL_RETURN_PARTY_TYPES : RAW_MATERIAL_RECEIPT_PARTY_TYPES;

export const isRawMaterialReceiptPartyType = (partyType: string): boolean =>
  (RAW_MATERIAL_RECEIPT_PARTY_TYPES as readonly string[]).includes(partyType);

/**
 * Who a Gatepass may be made for: customers only (owner, 24 Nov 2026 — not dealers or distributors either). One
 * list, read by the screen that offers parties and by the use cases that create and edit a gatepass, which refuse
 * any other. A gatepass made before this rule keeps its party: an edit may leave it, but not change to another.
 */
export const GATEPASS_PARTY_TYPES: readonly PartyType[] = ['CUSTOMER'];

export const isGatepassPartyType = (partyType: string): boolean =>
  (GATEPASS_PARTY_TYPES as readonly string[]).includes(partyType);

/**
 * Who a customer order may be written for (owner, 24 Nov 2026): the parties a Gatepass may be made for, since an order
 * is what a gatepass later dispatches — an order for anyone else could never be sent. The same list, so the two can
 * never disagree. As with a gatepass, an order made before the rule keeps its party: an edit may leave it.
 */
export const CUSTOMER_ORDER_PARTY_TYPES: readonly PartyType[] = GATEPASS_PARTY_TYPES;

export const isCustomerOrderPartyType = (partyType: string): boolean =>
  (CUSTOMER_ORDER_PARTY_TYPES as readonly string[]).includes(partyType);
export type PartyStatus = 'ACTIVE' | 'INACTIVE';

export interface PartyGroup {
  id: string;
  groupName: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Party {
  id: string;
  partyName: string;
  partyType: PartyType;
  contactPerson?: string;
  mobileNumber?: string;
  whatsAppNumber?: string;
  phoneNumber?: string;
  email?: string;
  address?: string;
  city?: string;
  partyGroupId?: string;
  remarks?: string;
  status: PartyStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePartyInput {
  partyName: string;
  partyType?: PartyType;
  contactPerson?: string;
  mobileNumber?: string;
  whatsAppNumber?: string;
  phoneNumber?: string;
  email?: string;
  address?: string;
  city?: string;
  partyGroupId?: string;
  remarks?: string;
  status?: PartyStatus;
}

export interface UpdatePartyInput extends CreatePartyInput {
  id: string;
}

export interface CreatePartyGroupInput {
  groupName: string;
  description?: string;
}

/**
 * The party group whose parties the showroom may bill and read by default (owner, 21 Dec 2026: "by default local group
 * parties are shown"). A choice on the party's own form, on or off, wins over it (local 148).
 */
export const SHOWROOM_DEFAULT_GROUP = 'LOCAL';

export const isShowroomDefaultGroup = (groupName: string | null | undefined): boolean =>
  (groupName ?? '').trim().toUpperCase() === SHOWROOM_DEFAULT_GROUP;

/** Whether the showroom may have this party: the form's choice when one was made, else its group decides. */
export const showroomAllowedOf = (choice: boolean | null, groupName: string | null | undefined): boolean =>
  choice ?? isShowroomDefaultGroup(groupName);
