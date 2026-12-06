import type { ElementType, HTMLAttributes } from 'react';

type Props = HTMLAttributes<HTMLElement> & {
  /** More opaque with a bigger blur; for dialogs. */
  strong?: boolean;
  as?: ElementType;
};

/** A translucent chrome surface. Never wrap video in it. */
export function GlassPanel({
  strong = false,
  as: Tag = 'div',
  className = '',
  children,
  ...rest
}: Props) {
  return (
    <Tag className={`${strong ? 'glass-strong' : 'glass'} rounded-card ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
