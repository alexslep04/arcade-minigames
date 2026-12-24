import { UPGRADES } from '../sim/config';
import type { DisguiseId, GameState, PlayerId, UpgradeId } from '../sim/types';
import { DISGUISES } from '../sim/wardrobe';

export interface InventoryView {
  items: { label: string; value: string }[];
  outfit: { id: DisguiseId; icon: string; name: string; wanted: boolean; pursued: boolean };
  disguises: {
    id: DisguiseId;
    icon: string;
    name: string;
    owned: boolean;
    equipped: boolean;
    wanted: boolean;
    canEquip: boolean;
  }[];
  /** 'Change in a restroom stall' when the player is outside a stall, else null. */
  equipHint: string | null;
}

export const INVENTORY_EQUIP_HINT = 'Change in a restroom stall';

/**
 * In-stall prompt to open the inventory, shown only when the player owns a
 * disguise beyond the default uniform (otherwise there is nothing to change).
 */
export function stallChangeHint(
  insideStall: boolean,
  wardrobe: GameState['players'][PlayerId]['wardrobe'],
  inventoryKeyLabel: string,
): string | null {
  if (!insideStall || wardrobe.unlocked.length <= 1) return null;
  return `Press [${inventoryKeyLabel}] to change disguise`;
}

const cash = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Pure view model for the Inventory modal (no DOM, no three). */
export function buildInventoryView(
  state: GameState,
  playerId: PlayerId,
  ctx: { insideStall: boolean; pursued: boolean },
): InventoryView {
  const player = state.players[playerId];
  const { wardrobe, crime, loan, barBuffs } = player;
  const items: InventoryView['items'] = [
    { label: 'Cash', value: cash(player.cashCents) },
    { label: 'Tickets', value: `${state.tickets.toLocaleString()} / Quota ${state.quota.toLocaleString()}` },
  ];
  if (crime.stolenCashCents + crime.stolenTickets > 0) {
    items.push({
      label: 'Hot Loot',
      value: `${cash(crime.stolenCashCents)} + ${crime.stolenTickets} Tickets — returned if caught`,
    });
  }
  if (loan.debtCents > 0) items.push({ label: 'Loan Debt', value: cash(loan.debtCents) });
  if (barBuffs.espressoActive) items.push({ label: 'Corporate Espresso', value: 'active this shift' });
  if (barBuffs.liquidLuckPlaysRemaining > 0) {
    items.push({ label: 'Liquid Luck', value: `${barBuffs.liquidLuckPlaysRemaining} plays` });
  }
  for (const id of Object.keys(UPGRADES) as UpgradeId[]) {
    const level = state.upgrades[id];
    if (level > 0) items.push({ label: UPGRADES[id].name, value: `Lv ${level}/${UPGRADES[id].maxLevel}` });
  }

  const isWanted = (id: DisguiseId) => wardrobe.wantedOutfitsThisShift.includes(id);
  const worn = DISGUISES[wardrobe.equipped];
  const canChange = ctx.insideStall && state.phase === 'shift';
  return {
    items,
    outfit: {
      id: wardrobe.equipped,
      icon: worn.icon,
      name: worn.name,
      wanted: isWanted(wardrobe.equipped),
      pursued: ctx.pursued,
    },
    disguises: (Object.keys(DISGUISES) as DisguiseId[]).map((id) => {
      const owned = wardrobe.unlocked.includes(id);
      const equipped = wardrobe.equipped === id;
      return {
        id,
        icon: DISGUISES[id].icon,
        name: DISGUISES[id].name,
        owned,
        equipped,
        wanted: isWanted(id),
        canEquip: owned && !equipped && canChange,
      };
    }),
    equipHint: ctx.insideStall ? null : INVENTORY_EQUIP_HINT,
  };
}
