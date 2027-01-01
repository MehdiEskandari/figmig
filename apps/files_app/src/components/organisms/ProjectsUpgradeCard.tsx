import { Button } from '@figmig/ui';
export function ProjectsUpgradeCard({ open }: { open(anchor: HTMLElement): void }) {
  return <Button className="all-projects-upgrade-card" data-open-upgrade-modal="" onClick={event => open(event.currentTarget)}>
    <span className="all-projects-upgrade-art" aria-hidden="true"><span /><span /><span /><span /><span className="all-projects-upgrade-plus"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M11.5 6a.5.5 0 0 1 .5.5V11h4.5a.5.5 0 0 1 0 1H12v4.5a.5.5 0 0 1-1 0V12H6.5a.5.5 0 0 1 0-1H11V6.5a.5.5 0 0 1 .5-.5" clipRule="evenodd" /></svg></span></span>
    <span className="all-projects-upgrade-copy"><strong>Upgrade to create more projects</strong><span>Get unlimited everything on the <a>Professional plan</a>.</span></span>
  </Button>;
}
