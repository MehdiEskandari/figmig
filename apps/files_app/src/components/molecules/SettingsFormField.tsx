import type { ComponentProps } from 'react';
import { Input } from '@figmig/ui';

export function SettingsFormField({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  return <label className="files-settings-subdialog-label">{label}<Input className="files-settings-subdialog-input" {...props} /></label>;
}
