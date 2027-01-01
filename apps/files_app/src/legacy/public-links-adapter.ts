export { connectPublicLinks } from '../features/public-links/controller';
import { publicLinksStore } from '../features/public-links/controller';
export const syncPublicLinks = () => publicLinksStore.getState().sync();
export const hasFreshPublicLink = (id: string) => publicLinksStore.getState().hasFresh(id);
export const runPublicLink = (action: 'copy' | 'revoke', id: string, opener?: HTMLElement | null) => publicLinksStore.getState().execute(action, id, opener);
