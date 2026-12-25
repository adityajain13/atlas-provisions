// Store presets: the Ontario chains and the US chains the Household screen offers, and the defaults for a new household.
// Pure data, slugs and the store preference defaults, no imports, so index.ts can use it without a cycle.

export const STORE_GROUPS = ['Loblaw', 'Metro', 'Sobeys', 'Albertsons', 'Kroger', 'Other'] as const;
export type StoreGroup = (typeof STORE_GROUPS)[number];

export interface StorePreset {
  id: string;
  name: string;
  group: StoreGroup;
  priceMatches: boolean;
  /** Extra merchant names Flipp uses for this store, matched like the name. */
  flippNames?: string[];
  /** The regions the preset is offered in: 'CA' (the default) and 'US'. Chains in both lists have both. */
  regions?: ('CA' | 'US')[];
}

// Price-match policies change and vary by store; these are defaults the user can toggle.
export const STORE_PRESETS: StorePreset[] = [
  // Loblaw
  { id: 'loblaws', name: 'Loblaws', group: 'Loblaw', priceMatches: false, flippNames: ['Loblaws City Market'] },
  { id: 'no-frills', name: 'No Frills', group: 'Loblaw', priceMatches: true, flippNames: ['NOFRILLS'] },
  {
    id: 'real-canadian-superstore',
    name: 'Real Canadian Superstore',
    group: 'Loblaw',
    priceMatches: true,
    flippNames: ['Superstore', 'RCSS'],
  },
  { id: 'zehrs', name: 'Zehrs', group: 'Loblaw', priceMatches: false },
  { id: 'fortinos', name: 'Fortinos', group: 'Loblaw', priceMatches: false },
  { id: 'valu-mart', name: 'Valu-mart', group: 'Loblaw', priceMatches: false },
  {
    id: 'your-independent-grocer',
    name: 'Your Independent Grocer',
    group: 'Loblaw',
    priceMatches: false,
    flippNames: ['YIG'],
  },
  { id: 'shoppers-drug-mart', name: 'Shoppers Drug Mart', group: 'Loblaw', priceMatches: false },
  // Metro
  { id: 'metro', name: 'Metro', group: 'Metro', priceMatches: false },
  { id: 'food-basics', name: 'Food Basics', group: 'Metro', priceMatches: false },
  { id: 'adonis', name: 'Adonis', group: 'Metro', priceMatches: false },
  // Sobeys
  { id: 'sobeys', name: 'Sobeys', group: 'Sobeys', priceMatches: false },
  { id: 'freshco', name: 'FreshCo', group: 'Sobeys', priceMatches: false },
  { id: 'foodland', name: 'Foodland', group: 'Sobeys', priceMatches: false },
  { id: 'longos', name: "Longo's", group: 'Sobeys', priceMatches: false, flippNames: ['Longos'] },
  { id: 'farm-boy', name: 'Farm Boy', group: 'Sobeys', priceMatches: false, flippNames: ['Farm Boy Markets'] },
  // Other
  { id: 'walmart', name: 'Walmart', group: 'Other', priceMatches: true, regions: ['CA', 'US'] },
  { id: 'costco', name: 'Costco', group: 'Other', priceMatches: false, regions: ['CA', 'US'] },
  { id: 'tt-supermarket', name: 'T&T Supermarket', group: 'Other', priceMatches: false, flippNames: ['T&T'] },
  { id: 'giant-tiger', name: 'Giant Tiger', group: 'Other', priceMatches: false },
  { id: 'nations-fresh-foods', name: 'Nations Fresh Foods', group: 'Other', priceMatches: false },
  { id: 'whole-foods-market', name: 'Whole Foods Market', group: 'Other', priceMatches: false, regions: ['CA', 'US'] },
  { id: 'al-premium-food-mart', name: 'Al Premium Food Mart', group: 'Other', priceMatches: false },
  // US (regions: ['US']). Albertsons and Kroger are grouped by their parent company.
  { id: 'us-safeway', name: 'Safeway', group: 'Albertsons', priceMatches: false, regions: ['US'] },
  { id: 'us-vons', name: 'Vons', group: 'Albertsons', priceMatches: false, regions: ['US'] },
  { id: 'us-albertsons', name: 'Albertsons', group: 'Albertsons', priceMatches: false, regions: ['US'] },
  { id: 'us-lucky', name: 'Lucky', group: 'Albertsons', priceMatches: false, regions: ['US'] },
  { id: 'us-kroger', name: 'Kroger', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-ralphs', name: 'Ralphs', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-food-4-less', name: 'Food 4 Less', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-fred-meyer', name: 'Fred Meyer', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-king-soopers', name: 'King Soopers', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-harris-teeter', name: 'Harris Teeter', group: 'Kroger', priceMatches: false, regions: ['US'] },
  { id: 'us-target', name: 'Target', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-smart-and-final', name: 'Smart & Final', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-stater-bros', name: 'Stater Bros. Markets', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-sprouts', name: 'Sprouts Farmers Market', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-save-mart', name: 'Save Mart', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-grocery-outlet', name: 'Grocery Outlet', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-winco', name: 'WinCo Foods', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-99-ranch', name: '99 Ranch Market', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-h-mart', name: 'H Mart', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-trader-joes', name: "Trader Joe's", group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-aldi', name: 'Aldi', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-publix', name: 'Publix', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-heb', name: 'H-E-B', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-food-lion', name: 'Food Lion', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-meijer', name: 'Meijer', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-wegmans', name: 'Wegmans', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-stop-and-shop', name: 'Stop & Shop', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-giant', name: 'Giant', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-shoprite', name: 'ShopRite', group: 'Other', priceMatches: false, regions: ['US'] },
  { id: 'us-hy-vee', name: 'Hy-Vee', group: 'Other', priceMatches: false, regions: ['US'] },
];

/** The presets offered for a region: Canadian ones for 'CA', US ones for 'US'. */
export function presetsForRegion(region: 'CA' | 'US'): StorePreset[] {
  return STORE_PRESETS.filter((p) => (p.regions ?? ['CA']).includes(region));
}

/** The id a typed store name gets: lowercase words joined by dashes. Empty when the name has no letters or digits. */
export function slugifyName(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// How a household picks between stores whose totals are close. 'cheapest' always takes the lowest total.
// 'prefer' keeps the higher-ranked store (the store list's order) unless a lower-ranked one saves enough on an item.
export const STORE_PREFERENCE_MODES = ['cheapest', 'prefer'] as const;
export type StorePreferenceMode = (typeof STORE_PREFERENCE_MODES)[number];

/** In 'prefer' mode a cheaper store must save the lesser of minSaving and this share of the top store's price for the item's packs. */
export const PREFER_SAVING_SHARE = 0.25;

export interface StorePreference {
  mode: StorePreferenceMode;
  /** Dollars a lower-ranked store must save on an item before it takes the item (capped at PREFER_SAVING_SHARE of its price). 0 to 50. */
  minSaving: number;
}

export const MAX_MIN_SAVING = 50;
export const DEFAULT_STORE_PREFERENCE: StorePreference = { mode: 'prefer', minSaving: 3 };

// Loblaw-family banners whose regular shelf prices the app reads, per store location (the unofficial site lookup in
// worker/src/pcexpress.ts). Keyed by the store preset id; a store with no entry gets no location picker. T&T is not
// here: its site blocks automated lookups, so its regular prices are not read (its flyers and receipts still count).
export const SITE_BANNER_IDS = [
  'loblaws',
  'nofrills',
  'superstore',
  'zehrs',
  'independent',
  'fortinos',
  'valumart',
] as const;
export type SiteBanner = (typeof SITE_BANNER_IDS)[number];

export const SITE_BANNER_NAMES: Record<SiteBanner, string> = {
  loblaws: 'Loblaws',
  nofrills: 'No Frills',
  superstore: 'Real Canadian Superstore',
  zehrs: 'Zehrs',
  independent: 'Your Independent Grocer',
  fortinos: 'Fortinos',
  valumart: 'Valu-mart',
};

const SITE_BANNER_BY_STORE: Record<string, SiteBanner> = {
  loblaws: 'loblaws',
  'no-frills': 'nofrills',
  'real-canadian-superstore': 'superstore',
  zehrs: 'zehrs',
  'your-independent-grocer': 'independent',
  fortinos: 'fortinos',
  'valu-mart': 'valumart',
};

/** The site banner a store preset is on, or undefined when its regular prices are not read. */
export function siteBannerOf(storeId: string): SiteBanner | undefined {
  return SITE_BANNER_BY_STORE[storeId];
}

export function isSiteBanner(value: string): value is SiteBanner {
  return (SITE_BANNER_IDS as readonly string[]).includes(value);
}

/** The store preset id a site banner belongs to (the inverse of siteBannerOf), or undefined. */
export function presetIdOfBanner(banner: SiteBanner): string | undefined {
  return Object.keys(SITE_BANNER_BY_STORE).find((id) => SITE_BANNER_BY_STORE[id] === banner);
}
