// The five groups of the Household screen. Each group is one page on a phone and one pane on a desktop.

export const GROUP_KEYS = ['people', 'shopping', 'food', 'kitchen', 'household'] as const;

export type GroupKey = (typeof GROUP_KEYS)[number];

export const GROUP_TITLES: Record<GroupKey, string> = {
  people: 'People & meals',
  shopping: 'Shopping',
  food: 'Food',
  kitchen: 'Kitchen',
  household: 'Household',
};

export function isGroupKey(value: string | undefined): value is GroupKey {
  return (GROUP_KEYS as readonly string[]).includes(value ?? '');
}
