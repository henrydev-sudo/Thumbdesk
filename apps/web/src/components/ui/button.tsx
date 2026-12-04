import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** One `primary` (accent-filled) button per screen. Everything else is outline or ghost. */
export const buttonVariants = cva(
  'inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded font-medium transition-colors disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent hover:bg-accent-hover disabled:bg-surface-2 disabled:text-text-3',
        outline: 'border border-border-strong bg-transparent text-text hover:bg-surface-2 disabled:border-border disabled:text-text-3 disabled:hover:bg-transparent',
        ghost: 'bg-transparent text-text-2 hover:bg-surface-2 hover:text-text disabled:text-text-3 disabled:hover:bg-transparent',
        soft: 'bg-accent-soft text-accent hover:bg-accent/20 disabled:bg-surface-2 disabled:text-text-3',
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-8 px-3 text-sm',
        lg: 'h-9 px-4 text-sm',
        icon: 'h-9 w-9 p-0',
        'icon-sm': 'h-7 w-7 p-0',
      },
    },
    defaultVariants: { variant: 'outline', size: 'md' },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, type = 'button', ...props }, ref) {
  return <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
