import type { AvatarProps } from '@figmig/ui';

export type ThemeMode = 'light' | 'dark' | 'system';
export interface WorkspaceMenuModel {
  type: 'workspace'; selected: string; canRequestSeat?: boolean;
  workspaces: readonly { id: string; label: string; initial: string; avatarBg: string; avatarColor: string; planTone: string; planLabel: string }[];
  organizations: readonly { id: string; name: string; initial: string }[];
}
export interface AccountMenuModel {
  type: 'account'; name: string; email: string; avatar: AvatarProps; communityEmail: string; hasCommunity: boolean;
  theme: ThemeMode; themes: readonly { id: ThemeMode; label: string }[];
  accounts: readonly { id: string; active: boolean; label: string; email: string; avatar: AvatarProps }[];
}
export interface HelpMenuModel {
  type: 'help'; items: readonly ({ separator: true } | { id: string; label: string; separator?: false })[];
}
