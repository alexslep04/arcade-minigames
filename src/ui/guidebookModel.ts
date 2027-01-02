/** V6: the text of the Break Room's guidebook. Pure: the numbers come from the config and the state. */
import { DEED_PERK_TEXT, DEED_PERKS } from '../sim/arcadeDeed';
import {
  ALL_JOBS_BONUS_CENTS, CLAW_MACHINE_TICKET_COST, DAILY_CHALLENGE_REWARD_TICKETS, DEED_PAYMENT_CENTS, DEED_PAYMENTS,
  JOB_REWARD_CENTS, JOBS_PER_SHIFT, LOAN_SHARK_CONFIG, MACHINES, SHAKEDOWN_FAIL_CUT_RATE, SHAKEDOWN_PASS_FEE_RATE,
  DELUXE_PRICE_CENTS, VENDING_PRICE_CENTS, SHIFT_DURATION_SECONDS, TICKET_CARRYOVER_RATE, WALLET_RETURN_TICKETS,
} from '../sim/config';
import { CONTRABAND_TOOLS } from '../sim/contraband';
import { MISSING_EQUIPMENT_FINE_CENTS, TOOL_IDS, TOOL_LABELS } from '../sim/equipment';
import { EXTRA_JOB_TYPES, JOB_TYPES, jobRewardCents, jobTool } from '../sim/jobs';
import { cashCarryoverRate } from '../sim/savings';
import { boughtTips } from '../sim/tips';
import type { GameState, JobType, PlayerId, ToolId } from '../sim/types';
import { formatPrompt, keyLabel, type KeyAction, type KeyBindings } from './keybinds';

export interface GuidebookPage {
  title: string;
  lines: readonly string[];
}

export const GUIDEBOOK_TOAST = "New here? There's a guidebook on the Break Room table.";

/** What to say as a shift starts, with the state after START_SHIFT: only a run's first shift has it. */
export function guidebookToast(state: GameState): string | null {
  return state.phase === 'shift' && state.shift === 1 ? GUIDEBOOK_TOAST : null;
}

const TIPS_PER_PAGE = 2;

const count = (n: number) => n.toLocaleString('en-US');
const percent = (rate: number) => `${Math.round(rate * 100)}%`;
/** "$3", or "$3.60" when it is not a round sum. */
const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

/** "A, B or C". */
const either = (names: readonly string[]) => `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
const toolNames = (tools: readonly ToolId[]) => either(tools.map((tool) => TOOL_LABELS[tool]));

/** The tools that only a crime uses. */
const JOB_TOOLS = new Set([...JOB_TYPES, ...EXTRA_JOB_TYPES].map(jobTool));
const CRIME_TOOLS = TOOL_IDS.filter((tool) => !JOB_TOOLS.has(tool));

function firstShift(state: GameState): string[] {
  const minutes = SHIFT_DURATION_SECONDS / 60;
  const quota = count(state.quota);
  return [
    ...(state.phase === 'shift'
      ? [`You are clocked in. A shift lasts ${minutes} minutes. Carry ${quota} tickets by the end: that is your quota.`]
      : [
        'Go to the Manager at his booth in the lobby. Press [E] to clock in.',
        `You then have ${minutes} minutes to get ${quota} tickets. That is your quota.`,
      ]),
    'Job Board behind the Manager. For jobs see pages 2 and 3.',
    'Spend job pay on games for tickets.',
    'Read page 6 before you clock out with the Manager.',
    'Below quota? Your run ends.',
    'The South and West stairs lead to basement storage. Time stops while you read.',
  ];
}

function controls(bindings: KeyBindings): string[] {
  const key = (action: KeyAction) => `[${keyLabel(bindings[action])}]`;
  const walk = (['moveForward', 'moveLeft', 'moveBack', 'moveRight'] as const).map(key).join(' ');
  return [
    `${walk} Walk. Move the mouse to look.`,
    `${key('sprint')} Hold to run. ${key('jump')} Jump.`,
    `${key('interact')} Use, talk, pick up or sit. Some things need a hold.`,
    `${key('work')} Work with a job's tool in your hand. Some jobs need a hold.`,
    `${key('inventory')} Inventory.`,
    `${key('changeDisguise')} Change outfit. Go into a restroom stall and shut the door first, so nobody sees you.`,
    `${key('skim')} Hold with the Skimmer. That is stealing.`,
    '[Esc] Pause, or close a window. In a running game it quits: no tickets.',
    'Change keys in the Pause menu.',
  ];
}

function jobsAndTools(state: GameState): string[] {
  const least = Math.min(...(Object.keys(JOB_REWARD_CENTS) as JobType[]).map((type) => jobRewardCents(state, type)));
  return [
    `The Job Board lists ${JOBS_PER_SHIFT} jobs. Each pays ${dollars(least)} or more. ` +
      `Finish all for ${dollars(ALL_JOBS_BONUS_CENTS)} extra.`,
    'Get tools in Maintenance. Carry one item.',
    'Take the South or West stairs to basement storage for supplies.',
    `Return tools by shift end or pay ${dollars(MISSING_EQUIPMENT_FINE_CENTS)} each.`,
    `No job needs the ${toolNames(CRIME_TOOLS)}. They are for stealing.`,
    `Hold the ${toolNames(CONTRABAND_TOOLS)} at shift end and a guard follows you next shift.`,
    'Dez at The Token Tap sells tips.',
  ];
}

function gamesAndTickets(): string[] {
  return [
    `Press [E] at a game to play. It usually costs ${dollars(MACHINES.snake.baseCostCents)}. Better scores pay more tickets.`,
    'If you leave early, you get no tickets or refund.',
    `Beat the Manager's Daily Challenge for ${DAILY_CHALLENGE_REWARD_TICKETS} extra tickets.`,
    `In the food court, a random soda costs ${dollars(VENDING_PRICE_CENTS)}. Aim at a Deluxe button and press [E] to choose for ${dollars(DELUXE_PRICE_CENTS)}.`,
    'See something sparkle? Hold [E] to search it, for cash, tickets or a lost wallet.',
    `Hand wallets in at the Lost & Found, beside the Manager, for ${WALLET_RETURN_TICKETS} tickets each.`,
  ];
}

function casino(): string[] {
  const { loanPresetsCents, initialDebtMultiplier, overdueInterestRate, garnishCashRate } = LOAN_SHARK_CONFIG;
  return [
    'The casino is the Grand Lucky Lounge, upstairs above the food court. It takes cash and pays cash, never tickets. You can lose every bet.',
    `Frank, in the dark red armchair there, lends ${either(loanPresetsCents.map(dollars))}. ` +
      `You owe ${initialDebtMultiplier} times that.`,
    'Pay him back, from cash you carry, by the end of your next shift.',
    `If not, at each shift start the debt grows ${percent(overdueInterestRate)}. He then takes up to ` +
      `${percent(garnishCashRate)} of your cash, even from your locker.`,
  ];
}

function lockerAndUpgrades(state: GameState): string[] {
  return [
    `When a shift ends, the quota tickets are taken. You keep ${percent(cashCarryoverRate(state))} of the cash and ` +
      `${percent(TICKET_CARRYOVER_RATE)} of the extra tickets you carry.`,
    'Your orange locker in this room keeps your cash, tickets and outfits. Fines and Frank can still take that cash. ' +
      'It opens only during a shift.',
    'Tickets in the locker do not count for the quota. Below quota, you lose the locker too.',
    'Buy upgrades with tickets at the Prize Counter in the lobby, before you clock in. Tickets you spend no longer count for the quota.',
  ];
}

function guardsAndDisguises(): string[] {
  return [
    'Seen stealing? Your outfit is wanted all shift. Seen trespassing? An alarm rings.',
    `Caught? You lose stolen things, then must beat a game's record. Win: pay ${percent(SHAKEDOWN_PASS_FEE_RATE)} of your cash. ` +
      `Lose: ${percent(SHAKEDOWN_FAIL_CUT_RATE)}, or all after an alarm. Then a guard follows you.`,
    "Workers carry the electrical room's keycard.",
    'Hide in big crates with lids ajar. Guards sometimes look inside.',
    'Lose the guards. Shut a stall door and press [C]. Seen changing? Your new outfit is wanted too.',
    `Get outfits from Dez or the Prize Claw at ${CLAW_MACHINE_TICKET_COST} tickets a try.`,
  ];
}

function buyingTheArcade(state: GameState): string[] {
  if (state.deed.owner !== null) {
    return [
      'This arcade is yours. There is nothing left to pay, and every perk is on:',
      ...DEED_PERKS.filter((perk) => perk !== 'owner').map((perk) => `${DEED_PERK_TEXT[perk]}.`),
      'You can keep working here as long as you make the quota.',
    ];
  }
  return [
    `You can buy this arcade with ${DEED_PAYMENTS} payments of ${dollars(DEED_PAYMENT_CENTS)} in cash. Cash in your locker counts.`,
    'Pay at the Prize Counter between shifts, one payment each time.',
    'Every payment sends the quota back to its first step.',
    ...DEED_PERKS.map((perk, i) => `Payment ${i + 1}: ${DEED_PERK_TEXT[perk]}.`),
    'They say there is another way.',
  ];
}

function savingAndShelves(): string[] {
  return [
    'Nothing saves by itself, not even when you leave. Press [Esc], then Save Run.',
    'Do it on the shift report or before you clock in, never during a shift.',
    'Each day has one save. A new one replaces it.',
    'Saves are only in this browser, at this web address.',
    'Gaps on the basement storage shelves hold a tool, soap refill or ticket roll. Press [E].',
    `They keep it only this shift. A tool left there brings a fine. Security takes the ${toolNames(CONTRABAND_TOOLS)}, and a guard follows you.`,
  ];
}

/** The pages as they read now, keys as the player has bound them. Dez's tips follow once one is bought. */
export function buildGuidebook(state: GameState, playerId: PlayerId, bindings: KeyBindings): readonly GuidebookPage[] {
  const page = (title: string, lines: readonly string[]): GuidebookPage =>
    ({ title, lines: lines.map((line) => formatPrompt(line, bindings)) });
  const tips = boughtTips(state, playerId).map((tip) => `${tip.title} — ${tip.text}`);
  const tipPages: GuidebookPage[] = [];
  for (let i = 0; i < tips.length; i += TIPS_PER_PAGE) {
    tipPages.push({ title: "Dez's Tips", lines: tips.slice(i, i + TIPS_PER_PAGE) });
  }
  return [
    page('Your First Shift', firstShift(state)),
    // Its keys are already the player's own: rewriting them again would mix up swapped ones.
    { title: 'Controls', lines: controls(bindings) },
    page('Jobs and Tools', jobsAndTools(state)),
    page('Games and Tickets', gamesAndTickets()),
    page('The Casino', casino()),
    page('Your Locker and Upgrades', lockerAndUpgrades(state)),
    page('Guards and Disguises', guardsAndDisguises()),
    page('Buying the Arcade', buyingTheArcade(state)),
    page('Saving and Shelves', savingAndShelves()),
    ...tipPages,
  ];
}
