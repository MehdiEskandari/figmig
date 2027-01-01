export interface ProfilePerson {
  readonly userId: string;
  readonly sessionId: string;
  readonly name: string;
  readonly avatarUrl: string;
  readonly color: string;
  readonly role: string;
  readonly active: boolean;
  readonly observed: boolean;
  readonly spotlight: boolean;
}
export interface ProfileMenuSnapshot {
  readonly actorKey: string;
  readonly self: ProfilePerson;
  readonly peers: readonly ProfilePerson[];
  readonly spotlightActive: boolean;
  readonly followerCount: number;
}
// Realtime owns presence, following, and spotlight. The React store owns only
// the popover and an immutable presentation snapshot of that authoritative state.
export interface ProfileMenuEngine {
  snapshot(): ProfileMenuSnapshot;
  closeOtherMenus(): void;
  toggleFollow(userId: string): void;
  toggleSpotlight(): void;
  requestSpotlight(userId: string): void;
  viewProfile(userId: string): void;
}
export type ProfileFocus = 'trigger' | 'spotlight' | 'ask' | `follow:${string}` | `more:${string}` | 'nested:ask' | 'nested:profile';
export type ProfileNavigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
