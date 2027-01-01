import { createContext, useContext } from 'react';
import { inspectorTypographyStore, type createInspectorTypographyStore } from './store';

/** UI ownership only; each consumer keeps its own typed native lease. */
const TypographyControlsContext = createContext({
  store: inspectorTypographyStore as ReturnType<typeof createInspectorTypographyStore>,
  selector: '[data-inspector-typography-root]',
  definition: false,
});
export const TypographyControlsProvider = TypographyControlsContext.Provider;
export const useTypographyControls = () => useContext(TypographyControlsContext);
