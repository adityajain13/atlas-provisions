import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { type Household } from '@provisions/shared';
import { AppearanceControl } from '../../components/Appearance';
import { HowItWorksDialog } from '../../components/HowItWorks';
import { SaveStatus } from '../../components/SaveStatus';
import { Header } from '../../components/Header';
import { Page } from '../../components/Page';
import { useSession } from '../../session';
import { useHouseholdDoc } from '../../lib/useHouseholdDoc';
import { getMembers } from '../../api';

import { AccessSection } from './AccessSection';
import { BudgetSection } from './BudgetSection';
import { CuisinesSection } from './CuisinesSection';
import { DishesSection } from './DishesSection';
import { EquipmentSection } from './EquipmentSection';
import { FixedMealsSection } from './FixedMealsSection';
import { FormsSection, StorageSection } from './FormsSection';
import { ItemRulesSection } from './ItemRulesSection';
import { LearnedSection } from './LearnedSection';
import { MembersSection } from './MembersSection';
import { PeopleSection } from './PeopleSection';
import { PhoneAppSection } from './PhoneAppSection';
import { RecipeLibrarySection } from './RecipeLibrarySection';
import { RecipeStepsSection } from './RecipeStepsSection';
import { PrepSection, ScheduleSection } from './ScheduleSection';
import { PlannerSection } from './PlannerSection';
import { CookOnceSection } from './CookOnceSection';
import { SpiceRackSection } from './SpiceRackSection';
import { StoresSection } from './StoresSection';
import { VarietySection } from './VarietySection';
import { GROUP_KEYS, GROUP_TITLES, isGroupKey, type GroupKey } from './groups';
import { groupSummaries, type MemberCounts } from './summaries';
import { ERROR_TEXT, type Update } from './ui';

// The group a desktop shows when the URL is /household, without a group. Its URL stays /household.
const DEFAULT_GROUP: GroupKey = 'people';

const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-herb';

// ---------- screen: routes to the index or one group ----------

export default function HouseholdScreen() {
  const { group } = useParams();
  if (group !== undefined && !isGroupKey(group)) return <Navigate to="/household" replace />;
  return <HouseholdPage group={isGroupKey(group) ? group : undefined} />;
}

// ---------- page: loads, holds state, autosaves ----------

function HouseholdPage({ group }: { group: GroupKey | undefined }) {
  const { h, update, loadError } = useHouseholdDoc();
  const members = useMemberCounts();
  const summaries = useMemo(() => groupSummaries(h, members), [h, members]);
  const shown: GroupKey = group ?? DEFAULT_GROUP;

  return (
    <Page drift>
      <Header
        title={group ? GROUP_TITLES[group] : 'Household'}
        status={<SaveStatus />}
        back={
          group ? (
            <Link to="/household" className={`-ml-1 flex min-h-11 items-center gap-1 self-start text-sm text-herb ${RING}`}>
              <ChevronIcon back />
              Household
            </Link>
          ) : undefined
        }
      />

      {!group && (
        <nav aria-label="Household groups" className="mt-8 flex flex-col gap-3 lg:hidden">
          {GROUP_KEYS.map((key) => (
            <GroupLink key={key} to={key} title={GROUP_TITLES[key]} summary={summaries[key]} card />
          ))}
        </nav>
      )}

      <div className="lg:mt-10 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-x-12">
        <nav aria-label="Household groups" className="hidden lg:sticky lg:top-10 lg:block">
          <ul className="flex flex-col gap-2">
            {GROUP_KEYS.map((key) => (
              <li key={key}>
                <GroupLink
                  to={key}
                  title={GROUP_TITLES[key]}
                  summary={summaries[key]}
                  current={key === shown}
                />
              </li>
            ))}
          </ul>
        </nav>

        <div className={group ? 'min-w-0' : 'hidden min-w-0 lg:block'}>
          {loadError && <p className={`mt-6 text-sm ${ERROR_TEXT}`}>Could not load: {loadError}</p>}
          {!h && !loadError && <p className="mt-10 text-sm text-muted">Loading&hellip;</p>}

          {h && (
            <div className="flex max-w-3xl flex-col gap-12 2xl:grid 2xl:max-w-none 2xl:grid-cols-2 2xl:items-start 2xl:gap-x-12 2xl:gap-y-12">
              <GroupSections group={shown} h={h} update={update} />
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}

/** The sections of one group, in the order they show. */
function GroupSections({ group, h, update }: { group: GroupKey; h: Household; update: Update }) {
  switch (group) {
    case 'people':
      return (
        <>
          <PeopleSection h={h} update={update} />
          <ScheduleSection h={h} update={update} />
          <FixedMealsSection h={h} update={update} />
          <PrepSection h={h} update={update} />
          <CookOnceSection h={h} update={update} />
        </>
      );
    case 'shopping':
      return (
        <>
          <StoresSection h={h} update={update} />
          <BudgetSection h={h} update={update} />
        </>
      );
    case 'food':
      return (
        <>
          <PlannerSection h={h} update={update} />
          <CuisinesSection h={h} update={update} />
          <DishesSection h={h} update={update} />
          <ItemRulesSection h={h} update={update} />
          <FormsSection h={h} update={update} />
          <VarietySection h={h} update={update} />
          <RecipeStepsSection h={h} update={update} />
          <LearnedSection />
        </>
      );
    case 'kitchen':
      return (
        <>
          <SpiceRackSection h={h} update={update} />
          <EquipmentSection h={h} update={update} />
          <StorageSection h={h} update={update} />
        </>
      );
    case 'household':
      return <HouseholdGroup />;
  }
}

/** Members, app access and the phone settings, then the Setup guide. The appearance and sign-out rows are phone-only. */
function HouseholdGroup() {
  const navigate = useNavigate();
  const [howOpen, setHowOpen] = useState(false);
  return (
    <>
      <div className="mt-6 flex flex-col gap-3 lg:col-span-2 lg:mt-0">
        <button
          type="button"
          onClick={() => navigate('/setup')}
          className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg border border-edge px-4 text-left text-sm text-paper hover:bg-line/30"
        >
          <span>Setup guide: walk through everything again</span>
          <span aria-hidden="true" className="text-herb">
            &rarr;
          </span>
        </button>
        <button
          type="button"
          onClick={() => setHowOpen(true)}
          className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg border border-edge px-4 text-left text-sm text-paper hover:bg-line/30"
        >
          <span>How it works</span>
          <span aria-hidden="true" className="text-herb">
            &rarr;
          </span>
        </button>
        {howOpen && <HowItWorksDialog onClose={() => setHowOpen(false)} />}
      </div>

      <MembersSection />
      <AccessSection />
      <RecipeLibrarySection />
      <PhoneAppSection />

      <div className="mt-10 border-t border-line pt-4 lg:hidden">
        <AppearanceControl />
      </div>
      <SessionRow />
    </>
  );
}

/** One group's entry: a card on the phone index, a row in the desktop sub-nav. */
function GroupLink({
  to,
  title,
  summary,
  card = false,
  current = false,
}: {
  to: GroupKey;
  title: string;
  summary: string;
  card?: boolean;
  current?: boolean;
}) {
  const base = `flex min-h-16 items-center justify-between gap-4 rounded-2xl border border-edge px-5 py-4 ${RING}`;
  const tone = card ? 'bg-surface' : current ? 'border-herbEdge bg-herbDeep' : '';
  return (
    <Link to={`/household/${to}`} aria-current={current ? 'page' : undefined} className={`${base} ${tone}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-base text-paper">{title}</span>
        {summary && <span className="mt-0.5 block truncate text-sm text-muted">{summary}</span>}
      </span>
      {card && <ChevronIcon />}
    </Link>
  );
}

function ChevronIcon({ back = false }: { back?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={back ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
    </svg>
  );
}

/** The member and invite counts for the Household summary. Null until the request answers, or when it fails. */
function useMemberCounts(): MemberCounts | null {
  const [counts, setCounts] = useState<MemberCounts | null>(null);
  useEffect(() => {
    let alive = true;
    getMembers()
      .then((v) => {
        if (alive) setCounts({ members: v.members, invites: v.invites });
      })
      .catch(() => {
        if (alive) setCounts(null);
      });
    return () => {
      alive = false;
    };
  }, []);
  return counts;
}

/** Who is signed in on this device, with sign out. */
function SessionRow() {
  const { state, signOut } = useSession();
  if (state.status !== 'in') return null;
  return (
    <p className="mt-10 border-t border-line pt-4 text-sm text-muted lg:hidden">
      Signed in as {state.email} ·{' '}
      <button type="button" onClick={() => void signOut()} className="text-herb">
        Sign out
      </button>
    </p>
  );
}
