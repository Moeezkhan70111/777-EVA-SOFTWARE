export type PartyType = 'CUSTOMER' | 'SUPPLIER' | 'CONTRACTOR' | 'DISTRIBUTOR' | 'DEALER' | 'TRANSPORTER';

/** Every party type, for checking one that arrives from outside. */
export const PARTY_TYPES: readonly PartyType[] = ['CUSTOMER', 'SUPPLIER', 'CONTRACTOR', 'DISTRIBUTOR', 'DEALER', 'TRANSPORTER'];

/** The party type a machine's two contractors must have (machine contractor, packing contractor). */
export const CONTRACTOR_PARTY_TYPE: PartyType = 'CONTRACTOR';

/**
 * Who a packet may be moved out TO on the Scan Out station: suppliers and contractors (owner
 * request, 0.3.6). One list, read by the use case that enforces it and the screen that offers it.
 */
export const RAW_MATERIAL_ISSUE_PARTY_TYPES: readonly PartyType[] = ['SUPPLIER', CONTRACTOR_PARTY_TYPE];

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
 * parties are shown"). A choice on the party's own form, on or off, wins over it (local 144).
 */
export const SHOWROOM_DEFAULT_GROUP = 'LOCAL';

export const isShowroomDefaultGroup = (groupName: string | null | undefined): boolean =>
  (groupName ?? '').trim().toUpperCase() === SHOWROOM_DEFAULT_GROUP;

/** Whether the showroom may have this party: the form's choice when one was made, else its group decides. */
export const showroomAllowedOf = (choice: boolean | null, groupName: string | null | undefined): boolean =>
  choice ?? isShowroomDefaultGroup(groupName);
