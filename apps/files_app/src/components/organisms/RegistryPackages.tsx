import { RegistryOrbit } from '../atoms/RegistryOrbit';
import { formatAdminLastActive } from '../../features/admin/presentation';
import type { RegistryPackage } from '../../features/workspace-registry/types';
export function RegistryPackages({ packages }: { packages: RegistryPackage[] }) {
  if (!packages.length) return <div className="admin-npm-empty"><RegistryOrbit /><strong>No published packages yet</strong><span>Packages published to this workspace appear here. Publishing from this page is not available yet.</span></div>;
  return <div className="admin-npm-list">{packages.map(item => <article key={item.id} className="admin-npm-package" data-registry-package={item.id}><div className="admin-npm-package-meta"><strong>{item.name}</strong><span>v{item.latest_version}</span></div>{item.description && <p>{item.description}</p>}<em>Updated {formatAdminLastActive(item.updated_at)}</em></article>)}</div>;
}
