// WHICH PERMISSION A WRITE NEEDS, per record type and action (docs/57 §4.2.6, docs/58 §4, Stage 2).
//
// One table, shipped here and as the cloud's `record_type_permissions` (cloud 050). A test reads the cloud migration and
// compares it row by row with this table, so the app and the cloud ask exactly one question.
//
// NOTHING READS THIS TO DECIDE A WRITE YET. Computer leases still decide who may write (docs/57 §14). The table is the
// rule the person guard will apply once a domain is switched to people (Stage 3 shadow, then the flips). It records
// today's rules, with the owner's decisions of 5 Dec 2026: M1, M3, M4, M5 keep today's rule; M2 lets anyone holding
// Enter Orders ask for a colour.
//
// HOW A ROW READS. A (record type, action) pair lists ALTERNATIVES; each alternative lists codes that are ALL required.
// [["gatepass", "gatepass-edit"]] = gatepass AND gatepass-edit. [["settings"], ["raw-material-setup"]] = either one.
// An administrator passes every row (an admin holds every permission), except a SYSTEM row, which only the automatic
// system actor holds (U10): no person, admin included, does PC1's automatic colour work by hand.

/** Only an administrator: the row names no screen anyone can be given. */
export const ADMIN_ONLY = "@admin";

/**
 * The automatic work PC1 does with nobody at the keyboard (docs/58 U10): filling an article's colour gaps and adding the
 * colours ordered on PC3. Held only by the system actor's role; never offered in the role editor.
 */
export const SYSTEM_PERMISSION = {
  ARTICLE_COLOURS: "system-article-colours",
} as const;

export const RECORD_ACTION = {
  CREATE: "create",
  CHANGE: "change",
  CANCEL: "cancel",
  /** PARTY: the discount rules on a party (DISCOUNT_POLICY), apart from its other details. */
  CHANGE_DISCOUNTS: "change-discounts",
  /** ARTICLE_SIZE: adding, removing and renaming an article's colour by hand (M3: Admin). */
  CHANGE_COLOURS: "change-colours",
  /** ARTICLE_SIZE: the automatic colour gaps (U10). */
  FILL_COLOUR_GAPS: "fill-colour-gaps",
  /** ARTICLE_COLOR_REQUEST: adding the asked-for colour to Product Master (U10). */
  FULFIL: "fulfil",
  /** MACHINE (M4): two permissions for one record, kept as today. */
  CREATE_MACHINE: "create-machine",
  ADD_MACHINE: "add-machine",
  CHANGE_STATUS: "change-status",
  ASSIGN_CONTRACTOR: "assign-contractor",
  /** INVENTORY_ITEM */
  CHANGE_MOVEMENT_CONFIG: "change-movement-config",
  REMOVE_FOR_GOOD: "remove-for-good",
  APPROVE_REMOVAL: "approve-removal",
  /** GATEPASS */
  DELIVERY_PROOF: "delivery-proof",
  DELETE: "delete",
} as const;
export type RecordAction = (typeof RECORD_ACTION)[keyof typeof RECORD_ACTION];

export interface RecordTypePermission {
  readonly aggregateType: string;
  readonly action: RecordAction;
  /** Alternatives; each one's codes are all required. */
  readonly anyOf: readonly (readonly string[])[];
}

const A = RECORD_ACTION;
const row = (aggregateType: string, action: RecordAction, ...anyOf: (readonly string[])[]): RecordTypePermission => ({ aggregateType, action, anyOf });
const same = (aggregateType: string, actions: readonly RecordAction[], ...anyOf: (readonly string[])[]): RecordTypePermission[] =>
  actions.map((action) => row(aggregateType, action, ...anyOf));

const CREATE_CHANGE_CANCEL = [A.CREATE, A.CHANGE, A.CANCEL] as const;
const SETUP = [["settings"], ["raw-material-setup"]] as const;
const ADMIN = [ADMIN_ONLY] as const;

/**
 * Every leased record type (docs/58 §4, rows 1–34) and PICTURE (the 35th once cloud 045 is applied), from the write
 * channels in apps/desktop/src/main/leaseChannels.ts and their handlers.
 */
export const RECORD_TYPE_PERMISSIONS: readonly RecordTypePermission[] = [
  // Parties
  row("PARTY", A.CREATE, ["party-form"]),
  row("PARTY", A.CHANGE, ["party-form"]),
  row("PARTY", A.CHANGE_DISCOUNTS, ["discount-policy"]),
  row("PARTY", A.CANCEL, ["party-form"]),
  row("PARTY_GROUP", A.CREATE, ["party-form"]),
  // Product master
  ...same("ARTICLE_SIZE", CREATE_CHANGE_CANCEL, ["product-form"]),
  row("ARTICLE_SIZE", A.CHANGE_COLOURS, ADMIN),
  row("ARTICLE_SIZE", A.FILL_COLOUR_GAPS, [SYSTEM_PERMISSION.ARTICLE_COLOURS]),
  row("ARTICLE_SERIES", A.CREATE, ["product-form"]),
  row("PRODUCT_GROUP", A.CREATE, ["product-form"]),
  ...same("PRODUCT_SUB_GROUP", [A.CREATE, A.CHANGE], ["product-form"]),
  row("PRODUCT_TYPE", A.CREATE, ["product-form"]),
  row("MAIN_GROUP", A.CREATE, ["product-form"]),
  ...same("COLOR_TRANSLATION", CREATE_CHANGE_CANCEL, ...SETUP),
  row("MACHINE", A.CREATE_MACHINE, ["stock"]),
  row("MACHINE", A.ADD_MACHINE, ["machine-program"]),
  row("MACHINE", A.CHANGE_STATUS, ["stock"]),
  row("MACHINE", A.ASSIGN_CONTRACTOR, ["machine-program"]),
  row("WORK_SECTION", A.CREATE, ...SETUP),
  // Raw material store
  ...same("INVENTORY_UNIT", [A.CREATE, A.CHANGE], ...SETUP),
  ...same("UNIT_LADDER_PRESET", CREATE_CHANGE_CANCEL, ["stock"]),
  ...same("INVENTORY_CATEGORY", [A.CREATE, A.CHANGE], ...SETUP),
  row("INVENTORY_CATEGORY", A.CANCEL, ADMIN),
  ...same("INVENTORY_ITEM", [A.CREATE, A.CHANGE, A.CHANGE_MOVEMENT_CONFIG, A.CANCEL], ["stock"]),
  row("INVENTORY_ITEM", A.REMOVE_FOR_GOOD, ["store-scanning"]),
  row("INVENTORY_ITEM", A.APPROVE_REMOVAL, ADMIN),
  ...same("STORE_HAND_VOUCHER", CREATE_CHANGE_CANCEL, ["store-scanning"]),
  row("PARTY_CLAIM_REQUEST", A.CREATE, ["store-scanning"]),
  // Carton stock and production
  ...same("MANUAL_PRODUCTION_ENTRY", CREATE_CHANGE_CANCEL, ["live-production"]),
  row("PRODUCTION_DAY", A.CREATE, ["live-production"]),
  row("CARTON_STOCK_ADJUSTMENT", A.CREATE, ADMIN),
  // Sales and dispatch
  row("GATEPASS", A.CREATE, ["gatepass"]),
  row("GATEPASS", A.CHANGE, ["gatepass", "gatepass-edit"]),
  row("GATEPASS", A.DELIVERY_PROOF, ["gatepass"]),
  row("GATEPASS", A.CANCEL, ["gatepass", "gatepass-cancel"]),
  row("GATEPASS", A.DELETE, ["gatepass", "gatepass-delete"]),
  row("GATEPASS_ORDER_ALLOCATION", A.CREATE, ["gatepass"]),
  row("GATEPASS_ORDER_ALLOCATION", A.CHANGE, ["gatepass", "gatepass-edit"]),
  ...same("SALE_VOUCHER", CREATE_CHANGE_CANCEL, ["sale-voucher-form"]),
  row("SALE_RETURN", A.CREATE, ["live-return"]),
  // Orders
  ...same("CUSTOMER_ORDER", [A.CREATE, A.CHANGE], ["orders-enter"]),
  row("CUSTOMER_ORDER", A.CANCEL, ["orders-cancel"]),
  row("ARTICLE_COLOR_REQUEST", A.CREATE, ["orders-enter"]),
  row("ARTICLE_COLOR_REQUEST", A.FULFIL, [SYSTEM_PERMISSION.ARTICLE_COLOURS]),
  // Accounts
  ...same("CASH_VOUCHER", CREATE_CHANGE_CANCEL, ["cash-voucher-form"]),
  ...same("PURCHASE_VOUCHER", CREATE_CHANGE_CANCEL, ["purchase-voucher-form"]),
  ...same("EMPLOYEE", [A.CREATE, A.CHANGE], ["salaries"]),
  ...same("PARTY_OPENING_BALANCE", CREATE_CHANGE_CANCEL, ADMIN),
  row("LEDGER_ARCHIVE_STATEMENT", A.CREATE, ["cash-voucher-form"]),
  row("LEDGER_ARCHIVE_STATEMENT", A.CANCEL, ADMIN),
  row("LEDGER_ARCHIVE_ENTRY_PAGE", A.CREATE, ["cash-voucher-form"]),
  row("LEDGER_ARCHIVE_ENTRY_PAGE", A.CANCEL, ADMIN),
  ...same("PARTY_CLAIM", [A.CREATE, A.CANCEL], ADMIN),
  row("PARTY_CLAIM_REJECTION", A.CREATE, ADMIN),
  // The 35th, once cloud 045 is applied (docs/58 §4, "Not in the 34").
  ...same("PICTURE", CREATE_CHANGE_CANCEL, ["pictures"]),
];

/** Who is asking: their effective permissions, and whether they are an administrator or the system actor. */
export interface WriteActor {
  readonly permissions: ReadonlySet<string>;
  readonly isAdmin: boolean;
}

/** The rows for one record type and action; empty when the table has none (an unknown write: refused). */
export function permissionRowsFor(aggregateType: string, action: string): readonly (readonly string[])[] {
  return RECORD_TYPE_PERMISSIONS.find((entry) => entry.aggregateType === aggregateType && entry.action === action)?.anyOf ?? [];
}

const isSystemAlternative = (codes: readonly string[]): boolean => codes.some((code) => code.startsWith("system-"));

/**
 * Whether this actor may make this write. An admin passes every row but a system row; anyone else needs every code of at
 * least one alternative. A pair the table does not know is refused, never allowed by default.
 */
export function mayWriteRecord(actor: WriteActor, aggregateType: string, action: string): boolean {
  return permissionRowsFor(aggregateType, action).some((codes) => {
    if (actor.isAdmin && !isSystemAlternative(codes)) return true;
    return codes.every((code) => code !== ADMIN_ONLY && actor.permissions.has(code));
  });
}

/** The table flattened to the cloud's rows: (type, action, alternative number, codes). Cloud 050 holds exactly these. */
export function recordTypePermissionRows(): Array<{ aggregateType: string; action: string; alternative: number; codes: readonly string[] }> {
  return RECORD_TYPE_PERMISSIONS.flatMap((entry) =>
    entry.anyOf.map((codes, index) => ({ aggregateType: entry.aggregateType, action: entry.action, alternative: index + 1, codes }))
  );
}
