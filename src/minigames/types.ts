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

/**
 * A cabinet game. Leaving it before `hasStarted()` costs nothing (the entry is
 * cancelled), so it flips exactly when the player leaves the start screen.
 */
export interface ArcadeMinigame extends MinigameController {
  hasStarted(): boolean;
}
