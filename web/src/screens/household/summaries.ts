// The one-line summary under each group's title on the Household index. Pure: no DOM, no requests.
import { CUISINES, DAY_LONG, cuisineLevel, plannerOf, type Household, type MembersView } from '@provisions/shared';
import { GROUP_KEYS, type GroupKey } from './groups';
import { cookOnceSummaryParts } from '../../lib/cookOnce';

export type GroupSummaries = Record<GroupKey, string>;

/** The member and invite lists, as the members request returns them. */
export type MemberCounts = Pick<MembersView, 'members' | 'invites'>;

const SEPARATOR = ' · ';
const NAMES_SHOWN = 2;
const FIXED_MEALS_SHOWN_FROM = 3;
const FAVOURITES_SHOWN = 2;

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function money(amount: number): string {
  return `$${Number.isInteger(amount) ? String(amount) : amount.toFixed(2)}`;
}

export function peopleSummary(h: Household): string {
  const parts: string[] = [];
  const names = h.people.map((p) => p.name);
  if (names.length === 0) {
    parts.push('No people yet');
  } else {
    parts.push(names.length === 1 ? '1 person' : count(names.length, 'person', 'people'));
    const shown = names.slice(0, NAMES_SHOWN).join(', ');
    parts.push(names.length > NAMES_SHOWN ? `${shown} +${names.length - NAMES_SHOWN}` : shown);
  }
  if (h.prepDay) parts.push(`prep on ${DAY_LONG[h.prepDay]}s`);
  const active = h.fixedMeals.filter((m) => m.active).length;
  if (active >= FIXED_MEALS_SHOWN_FROM) parts.push(`${active} fixed meals`);
  parts.push(...cookOnceSummaryParts(h));
  return parts.join(SEPARATOR);
}

export function shoppingSummary(h: Household): string {
  if (h.stores.length === 0) return 'No stores yet';
  const on = h.stores.filter((s) => s.enabled);
  const parts = [on.length === 0 ? 'No stores on' : count(on.length, 'store')];
  if (on[0]) parts.push(`${on[0].name} first`);
  parts.push(h.defaultBudget > 0 ? `${money(h.defaultBudget)} a week` : 'No budget set');
  return parts.join(SEPARATOR);
}

export function foodSummary(h: Household): string {
  const often = CUISINES.filter((c) => cuisineLevel(h.cuisines, c.key) === 'often').map((c) => c.label);
  const favourites = often.length > 0 ? `${often.slice(0, FAVOURITES_SHOWN).join(', ')} often` : 'No favourite cuisines';
  const never = h.itemRules.filter((r) => r.rule === 'never').length;
  const parts = [favourites, never === 0 ? 'No never-buy rules' : count(never, 'never-buy rule')];
  if (plannerOf(h) === 'claude') parts.push('Claude plans');
  if (h.recipeDetail === 'detailed') parts.push('detailed steps');
  return parts.join(SEPARATOR);
}

export function kitchenSummary(h: Household): string {
  const spices = h.onHand.length + h.onHandCustom.length;
  const tools = h.equipment.filter((e) => e.owned).length;
  return [count(spices, 'spice'), count(tools, 'tool')].join(SEPARATOR);
}

/** Members and pending invites. Empty when the members list is not known yet. */
export function householdSummary(members: MemberCounts | null): string {
  if (!members) return '';
  const parts = [count(members.members.length, 'member')];
  if (members.invites.length > 0) parts.push(count(members.invites.length, 'invite'));
  return parts.join(SEPARATOR);
}

/** Every group's summary. A group whose data is not loaded yet gets an empty string, which the page does not show. */
export function groupSummaries(h: Household | null, members: MemberCounts | null): GroupSummaries {
  const byKey: GroupSummaries = {
    people: h ? peopleSummary(h) : '',
    shopping: h ? shoppingSummary(h) : '',
    food: h ? foodSummary(h) : '',
    kitchen: h ? kitchenSummary(h) : '',
    household: householdSummary(members),
  };
  return Object.fromEntries(GROUP_KEYS.map((k) => [k, byKey[k]])) as GroupSummaries;
}
