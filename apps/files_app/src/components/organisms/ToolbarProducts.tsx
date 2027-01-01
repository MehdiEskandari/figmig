import { fileCreationStore } from '../../features/file-creation/controller';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { toolbarStore } from '../../features/toolbar/toolbar-store';
import { ProductPill } from '../molecules/ProductPill';
import { ToolbarIcon } from '../atoms/ToolbarIcon';

export function ToolbarProducts() {
  const busy = useStore(fileCreationStore, state => state.kind !== null);
  const canCreate = useStore(toolbarStore, (s) => s.canCreateDesign);
  const title = useStore(toolbarStore, (s) => s.createDesignTitle);
  const moreOpen = useStore(toolbarStore, (s) => s.menu === 'product-more');
  return <nav className="product-pills" aria-label="Products">
    <ProductPill product="design" label="Design" busy={busy} readOnly={!canCreate} title={title}
      onClick={(event) => { event.stopPropagation(); toolbarStore.getState().commands?.action('new-design', event.currentTarget); }} />
    <ProductPill product="figjam" label="FigJam" disabled /><ProductPill product="slides" label="Slides" disabled /><ProductPill product="make" label="Make" disabled />
    <Button className={`product-pill product-pill--more${moreOpen ? ' is-open' : ''}`} aria-label="More" aria-haspopup="menu" aria-expanded={moreOpen}
      data-floating-panel="product-more" onClick={(event) => { event.stopPropagation(); toolbarStore.getState().commands?.openMenu('product-more', event.currentTarget); }}>
      <span>More</span><ToolbarIcon name="more" />
    </Button>
  </nav>;
}
