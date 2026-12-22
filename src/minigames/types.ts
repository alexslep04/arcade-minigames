/**
 * Result returned when an arcade or casino minigame concludes.
 */
export interface MinigameResult {
  baseTickets: number;
  completedNaturally: boolean;
}

/**
 * Lifecycle interface shared by all 2D minigame overlays.
 */
export interface MinigameController {
  mount(container: HTMLElement): void;
  update(dt: number): void;
  handleEscape(): void;
  forceEnd(): MinigameResult;
  unmount(): void;
  getDisplayCanvas(): HTMLCanvasElement | null;
}
