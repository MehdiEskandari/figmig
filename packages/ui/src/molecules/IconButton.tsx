import { Button } from '../atoms/Button';
import type { ButtonProps } from '../atoms/Button';

type IconButtonProps = Omit<ButtonProps, 'aria-label'> & { label: string };

export function IconButton({ label, title = label, ...props }: IconButtonProps) {
  return <Button aria-label={label} title={title} {...props} />;
}
