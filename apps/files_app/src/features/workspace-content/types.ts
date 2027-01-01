import type { AdminReadHost } from '../admin/types';
export type ContentTab = 'drafts' | 'projects';
export type ContentSortKey = 'name' | 'files' | 'activity';
export interface ContentSort { key: ContentSortKey; direction: 'ascending' | 'descending' }
interface ContentBase { id: string; name: string; files: number; updatedAt: string | null }
export interface DraftOwner extends ContentBase { kind: 'drafts'; email: string; updatedAt: string }
export interface ConnectedProject extends ContentBase { kind: 'projects'; archived: boolean }
export type ContentRecord = DraftOwner | ConnectedProject;
export interface ContentHost extends AdminReadHost { workspace(): { id: string; label: string } }
