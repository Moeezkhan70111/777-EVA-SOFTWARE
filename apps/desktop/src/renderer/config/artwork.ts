// Artwork for the Home dashboard cards — one place to change it (R3). The files live in
// src/renderer/assets and are copied to dist by scripts/build-renderer.mjs, so they work offline.

/** The injection moulding machine drawn on the Machine Program card. */
export const MACHINE_ARTWORK_URL = "./assets/machines/machine.png";

/**
 * The gatepass, truck and warehouse scene on the Create Gatepass card. It carries its own green
 * cloud and sparks (cut from the owner's card design), so the card does not draw them again.
 */
export const CREATE_GATEPASS_ARTWORK_URL = "./assets/gatepass/create-gatepass.png";

/**
 * The Gatepass List card: the list panel in front of the warehouse, truck and barrier. Drawn as
 * a vector (SVG), so it stays sharp at any size; the card draws its green cloud and sparks.
 */
export const GATEPASS_LIST_ARTWORK_URL = "./assets/gatepass/gatepass-list.svg";

/**
 * The portrait on the Store page header's profile button (0.4.1): one picture for every user, cut from
 * the owner's header design (60px). Replace the file with the original artwork for a sharper one.
 */
export const STORE_AVATAR_URL = "./assets/store/avatar.png";

/**
 * The two Dashboard cards: the uppers, and the Dana bags with their pellets. Cut from the owner's
 * dashboard design with the card surface around them made transparent, so they sit on the live card.
 */
export const UPPER_STOCK_ARTWORK_URL = "./assets/stock/upper-stock.png";
export const DANA_STOCK_ARTWORK_URL = "./assets/stock/dana-stock.png";

/** The Carton Stock card: three 777 SEVEN cartons with slippers, from the owner's card design, cut the same way. */
export const CARTON_STOCK_ARTWORK_URL = "./assets/stock/carton-stock.png";

/** The Khaali Carton card (2 Jan 2027): open cartons with nothing inside and a stack of flat ones, drawn as a vector. */
export const EMPTY_CARTON_ARTWORK_URL = "./assets/stock/empty-carton.svg";

/**
 * The Daily Production card (14 Nov 2026): a production sheet with its day's bars, a machine and a finished 777
 * carton. Drawn as a vector (SVG) in the cards' sky palette, so it stays sharp; the card draws its cloud and sparks.
 */
// Since 21 Dec 2026 the owner's new design (the moulding machine, a desk calendar, the day's sheet and a stack of soles), cut from their card like Carton Stock.
export const DAILY_PRODUCTION_ARTWORK_URL = "./assets/production/daily-production.png";

/**
 * The Pending Orders card (docs/52): a party's order sheet with lines ticked off by gatepasses and lines still waiting,
 * two 777 cartons and an amber hourglass for what is owed. Drawn as a vector (SVG) in the sky cards' palette, like
 * Daily Production; it carries its own ground, so the card draws no cloud.
 */
// Since 29 Nov 2026 the owner's own design (cartons, a red clock, every line waiting), cut from their card.
export const PENDING_ORDERS_ARTWORK_URL = "./assets/orders/pending-orders.png";
/**
 * The Enter Orders card (owner, 24 Nov 2026): an order sheet being written line by line, a pen on the line being typed,
 * two 777 cartons and a blue "+" for a new order. A vector (SVG) drawn like Pending Orders, carrying its own ground.
 */
// Since 29 Nov 2026 the owner's own design (quantities being set, a pen, Add Order), cut from their card.
export const ENTER_ORDERS_ARTWORK_URL = "./assets/orders/enter-orders.png";
/**
 * The Customer Balance card (owner, 25 Nov 2026): a customer balance sheet with what each owes and the total in
 * rupees, a balance scale weighing what is owed against what is received, a stack of coins and a blue rupee badge.
 * A vector (SVG) drawn like Enter Orders and Pending Orders, carrying its own ground.
 */
// Since 29 Nov 2026 the owner's own design (the balance sheet, a calculator, a rising chart), cut from their card.
export const CUSTOMER_BALANCE_ARTWORK_URL = "./assets/billing/customer-balance.png";
/** Cash Customer Billing's Dashboard card, on the showroom's computer: the billing artwork until its own is made. */
export const CASH_BILL_ARTWORK_URL = CUSTOMER_BALANCE_ARTWORK_URL;
/** Cash Bills' Dashboard card, on the showroom's computer: the bill list's artwork until its own is made. */
export const CASH_BILL_LIST_ARTWORK_URL = GATEPASS_LIST_ARTWORK_URL;
/**
 * The Salaries card (owner's design, 29 Nov 2026): a pay envelope with notes, a calendar with the day ticked, a stack of
 * rupee coins and an employee's salary sheet. Cut from the owner's card with the card surface made transparent, like
 * Carton Stock, so it sits on the live (mint) card.
 */
export const SALARIES_ARTWORK_URL = "./assets/billing/salaries.png";
/** The Pictures card (29 Nov 2026): a poster, a rate list and a photo, and a magnifier, in the blue cards' palette. */
export const PICTURES_ARTWORK_URL = "./assets/pictures/pictures.svg";
