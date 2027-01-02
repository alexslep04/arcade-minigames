import { COUNTERFEIT_LABEL, PLUSHIE_PRICE_CENTS, RADIO_PRICE_CENTS, UPGRADES } from '../sim/config';
import { DEED_PERK_TEXT, DEED_PERKS, hasPerk } from '../sim/arcadeDeed';
import { heldItem, OVERRIDE_CARD_LABEL, TOOL_PURPOSE } from '../sim/equipment';
import { isKeyValid } from '../sim/contraband';
import { carriesDeed } from '../sim/heist';
import type {
  DisguiseId, GameState, HeldItem, JobStatus, PlayerId, PlayerState, SecurityKey, ToolId, UpgradeId, Wallet,
} from '../sim/types';
import { carriedDisguises, DISGUISES, wearableDisguises } from '../sim/wardrobe';
import { activeBuffs } from './buffChips';
import { buildJobBoardView, type JobBoardView } from './jobBoardModel';
import { describeHeld, heldItemHint } from './toolbarModel';

export interface InventoryView {
  items: { label: string; value: string }[];
  jobs: { label: string; status: JobStatus }[];
  /** The job a power cut posts, listed below the current board's. */
  extraJob: JobBoardView['extra'];
  outfit: { id: DisguiseId; icon: string; name: string; wanted: boolean; pursued: boolean };
  disguises: {
    id: DisguiseId;
    icon: string;
    name: string;
    equipped: boolean;
    wanted: boolean;
    canEquip: boolean;
  }[];
  /** Owned disguises in the locker; the modal shows `${n} more in your locker` when n > 0. */
  disguisesInLocker: number;
  /** The one thing in the player's hands, if any: a tool, glasses, a job item or the deed. */
  tools: { id: ToolId | Exclude<HeldItem['kind'], 'tool'>; label: string; value: string }[];
  /** Carried wallets, Override Cards, Security Keycards, guard radios, plushies and counterfeits; what is in the locker is not listed. */
  pockets: {
    wallets: { id: string; label: string; canEmpty: boolean }[];
    /** One label per carried keycard. */
    keys: string[];
    overrideCards: number;
    radios: number;
    /** Where, or before a shift when, a wallet can be used. */
    walletHint: string;
    plushies: number;
    counterfeits: number;
  };
  /** Nothing beyond the basics: empty hands, no pocket items, hot loot, cards, job cash or carried disguise (jobs aren't carried). */
  empty: boolean;
  /** 'Change in a restroom' when the player is outside a restroom, else null. */
  equipHint: string | null;
}

export const INVENTORY_EQUIP_HINT = 'Change in a restroom';
export const WALLET_RETURN_HINT = 'Return it at the Lost & Found';
export const WALLET_WAIT_HINT = 'Once your shift starts';

/** V5D: beside the vault's code. Not shown to somebody with an espresso in him. */
export const LONG_RUN_HINT = "It's a long run to the front doors. An espresso helps.";

/** `text` about the vault's code, with the hint after it if it helps this player. */
export function withLongRunHint(text: string, player: PlayerState): string {
  return player.barBuffs.espressoActive ? text : `${text} ${LONG_RUN_HINT}`;
}

/** Where each tool goes back to, or what carrying it risks. */
const TOOL_NOTES: Record<ToolId, string> = {
  cabinetKey: 'return to the key board',
  toolkit: 'return to the maintenance room',
  mop: 'return to the maintenance room',
  skimmer: "contraband if you're caught",
  jukeboxKey: 'return to the key board',
  plunger: 'return to the maintenance room',
  wireClippers: "contraband if you're caught",
  repairKit: 'return to the maintenance room',
};

function toolValue(tool: ToolId): string {
  const purpose = TOOL_PURPOSE[tool];
  return `${purpose[0].toUpperCase()}${purpose.slice(1)} — ${TOOL_NOTES[tool]}`;
}

/**
 * In-restroom prompt for Change Disguise, shown only when the player carries at
 * least one disguise (otherwise there is nothing to change into).
 * `[C]` is a token: pass the result through `formatPrompt`.
 */
export function restroomChangeHint(
  insideRestroom: boolean,
  player: Pick<PlayerState, 'wardrobe' | 'locker'>,
): string | null {
  if (!insideRestroom || carriedDisguises(player).length === 0) return null;
  return 'Press [C] to change disguise';
}

/** A carried wallet, with what is inside. */
export function walletLabel(wallet: Wallet): string {
  return `Lost Wallet — ${cash(wallet.cashCents)} inside`;
}

/** A keycard opens its doors only in the shift it was lifted. */
export function securityKeyLabel(key: SecurityKey, shift: number): string {
  return `${key.maintenance ? 'Maintenance' : 'Security'} Keycard (${isKeyValid(key, shift) ? 'valid' : 'expired'})`;
}

/** The Inventory's one row for all carried Override Cards. */
export function overrideCardRow(count: number): { label: string; value: string } {
  return {
    label: `${OVERRIDE_CARD_LABEL} ×${count}`,
    value: 'Boosts a game or wipes its record; use with the Toolkit',
  };
}

/** The Inventory's one row for all carried guard radios. */
export function radioRow(count: number): { label: string; value: string } {
  return { label: `Guard Radio ×${count}`, value: `Dez pays ${cash(RADIO_PRICE_CENTS)} each` };
}

/** The Inventory's one row for all carried plushies. */
export function plushieRow(count: number): { label: string; value: string } {
  return { label: `Claw Plushie ×${count}`, value: `Dez pays ${cash(PLUSHIE_PRICE_CENTS)} each` };
}

/** The Inventory's one row for all carried counterfeits. */
export function counterfeitRow(count: number): { label: string; value: string } {
  return {
    label: `${COUNTERFEIT_LABEL} ×${count.toLocaleString()}`,
    value: 'Buy upgrades with them. They never count toward quota.',
  };
}

export const cash = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** What is in the player's hands, with what it is for or where it goes. */
function heldRow(item: HeldItem): InventoryView['tools'][number] {
  return item.kind === 'tool'
    ? { id: item.tool, label: describeHeld(item), value: toolValue(item.tool) }
    : { id: item.kind, label: describeHeld(item), value: heldItemHint(item) ?? '' };
}

/** Pure view model for the Inventory modal (no DOM, no three). */
export function buildInventoryView(
  state: GameState,
  playerId: PlayerId,
  ctx: { insideRestroom: boolean; pursued: boolean },
): InventoryView {
  const player = state.players[playerId];
  const { wardrobe, crime, loan, staff, pockets } = player;
  const items: InventoryView['items'] = [
    { label: 'Cash', value: cash(player.cashCents) },
    { label: 'Tickets', value: `${state.tickets.toLocaleString()} / Quota ${state.quota.toLocaleString()}` },
  ];
  const stored = [
    ...(player.locker.cashCents > 0 ? [cash(player.locker.cashCents)] : []),
    ...(player.locker.tickets > 0
      ? [`${player.locker.tickets.toLocaleString()} ${player.locker.tickets === 1 ? 'Ticket' : 'Tickets'}`]
      : []),
    ...(player.locker.counterfeits > 0
      ? [`${player.locker.counterfeits.toLocaleString()} Counterfeit ${player.locker.counterfeits === 1 ? 'Ticket' : 'Tickets'}`]
      : []),
  ];
  if (stored.length > 0) items.push({ label: 'In Your Locker', value: stored.join(' + ') });
  const hasHotLoot = crime.stolenCashCents + crime.stolenTickets > 0;
  if (hasHotLoot) {
    items.push({
      label: 'Hot Loot',
      value: `${cash(crime.stolenCashCents)} + ${crime.stolenTickets} Tickets — returned if caught`,
    });
  }
  const { code, sealed } = state.heist;
  if (code !== null && !sealed) {
    items.push({ label: `Vault code: ${code}`, value: withLongRunHint('Works this shift only.', player) });
  }
  if (loan.debtCents > 0) items.push({ label: 'Loan Debt', value: cash(loan.debtCents) });
  for (const { name, status } of activeBuffs(state, playerId)) items.push({ label: name, value: status });
  for (const id of Object.keys(UPGRADES) as UpgradeId[]) {
    const level = state.upgrades[id];
    if (level > 0) items.push({ label: UPGRADES[id].name, value: `Lv ${level}/${UPGRADES[id].maxLevel}` });
  }
  for (const perk of DEED_PERKS) {
    if (hasPerk(state, perk)) items.push({ label: 'Deed Perk', value: DEED_PERK_TEXT[perk] });
  }

  // With the deed in hand whatever they put on is wanted at once.
  const isWanted = (id: DisguiseId) => carriesDeed(state) || wardrobe.wantedOutfitsThisShift.includes(id);
  const worn = DISGUISES[wardrobe.equipped];
  const canChange = ctx.insideRestroom && state.phase === 'shift';
  const { jobs, extra: extraJob } = buildJobBoardView(state);
  const held = heldItem(state, playerId);
  const tools = held ? [heldRow(held)] : [];
  // The uniform and the carried disguises; the rest are in the locker.
  const onYou = wearableDisguises(player);
  const wallets = pockets.wallets.map((wallet) => ({
    id: wallet.id,
    label: walletLabel(wallet),
    canEmpty: state.phase === 'shift',
  }));
  const keys = pockets.securityKeys.map((key) => securityKeyLabel(key, state.shift));
  return {
    items,
    jobs,
    extraJob,
    tools,
    pockets: {
      wallets,
      walletHint: state.phase === 'shift' ? WALLET_RETURN_HINT : WALLET_WAIT_HINT,
      keys,
      overrideCards: staff.overrideCards,
      radios: pockets.radios,
      plushies: pockets.plushies,
      counterfeits: pockets.counterfeits,
    },
    empty:
      tools.length === 0 &&
      wallets.length === 0 &&
      keys.length === 0 &&
      pockets.radios <= 0 &&
      pockets.plushies <= 0 &&
      pockets.counterfeits <= 0 &&
      !hasHotLoot &&
      staff.overrideCards <= 0 &&
      onYou.every((id) => id === 'default'),
    outfit: {
      id: wardrobe.equipped,
      icon: worn.icon,
      name: worn.name,
      wanted: isWanted(wardrobe.equipped),
      pursued: ctx.pursued,
    },
    disguises: onYou.map((id) => {
      const equipped = wardrobe.equipped === id;
      return {
        id,
        icon: DISGUISES[id].icon,
        name: DISGUISES[id].name,
        equipped,
        wanted: isWanted(id),
        canEquip: !equipped && canChange,
      };
    }),
    disguisesInLocker: player.locker.disguises.length,
    equipHint: ctx.insideRestroom ? null : INVENTORY_EQUIP_HINT,
  };
}
