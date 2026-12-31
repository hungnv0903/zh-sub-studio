'use client';

import { cn } from '@/lib/utils';

interface BuSubLogoProps {
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
  showWordmark?: boolean;
  className?: string;
}

export function BuSubLogo({
  size = 'md',
  subtitle,
  showWordmark = true,
  className,
}: BuSubLogoProps) {
  const iconDim =
    size === 'lg' ? 'h-11 w-11 rounded-xl' : size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-lg';
  const titleClass =
    size === 'lg' ? 'text-2xl tracking-tight' : size === 'sm' ? 'text-sm tracking-tight' : 'text-base tracking-tight';

  return (
    <div className={cn('flex items-center gap-2.5 select-none', className)}>
      <div
        className={cn(
          'shrink-0 bg-primary text-primary-foreground flex items-center justify-center shadow-[0_0_24px_rgba(163,230,53,0.18)]',
          iconDim,
        )}
        aria-hidden="true"
      >
        {/* Custom BuSub geometric mark: rounded frame + stylized subtitle lines & play-cut B motif */}
        <svg
          viewBox="0 0 32 32"
          fill="none"
          className={size === 'lg' ? 'h-7 w-7' : size === 'sm' ? 'h-5 w-5' : 'h-5.5 w-5.5'}
        >
          <rect
            x="4"
            y="6"
            width="24"
            height="20"
            rx="5"
            stroke="currentColor"
            strokeWidth="2.4"
          />
          <path
            d="M11 11.5H17.2C18.9 11.5 20.1 12.45 20.1 13.9C20.1 14.95 19.45 15.7 18.45 15.95C19.75 16.2 20.6 17.1 20.6 18.35C20.6 19.95 19.25 20.9 17.35 20.9H11V11.5Z"
            fill="currentColor"
          />
          <path
            d="M13.6 15.05H16.5C17.15 15.05 17.55 14.72 17.55 14.18C17.55 13.65 17.15 13.35 16.5 13.35H13.6V15.05Z"
            fill="#A3E635"
          />
          <path
            d="M13.6 19.05H16.85C17.55 19.05 18 18.7 18 18.12C18 17.52 17.55 17.18 16.85 17.18H13.6V19.05Z"
            fill="#A3E635"
          />
          <rect x="22.1" y="17.8" width="2.5" height="3.1" rx="0.8" fill="currentColor" />
        </svg>
      </div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <div className={cn('font-heading font-bold text-on-surface flex items-center gap-0.5', titleClass)}>
            <span>Bu</span>
            <span className="text-primary">Sub</span>
          </div>
          {subtitle && (
            <span className="mt-0.5 text-[11px] font-medium text-on-surface-variant truncate max-w-[140px] sm:max-w-[240px] lg:max-w-[300px]">
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
