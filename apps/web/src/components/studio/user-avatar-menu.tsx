'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { HardDrive, KeyRound, LogOut, Sparkles, Trash2 } from 'lucide-react';
import {
  clearAllLocalVideos,
  getLocalMediaUsage,
  type LocalMediaUsage,
} from '@/lib/local-media-store';
import type { AuthUser } from '@/lib/types';

interface UserAvatarMenuProps {
  user: AuthUser;
  hasByok: boolean;
  onOpenByok: () => void;
  onSignOut: () => void;
  onCacheCleared?: () => void;
}

function getInitials(email: string): string {
  const local = email.split('@')[0]?.trim() || 'U';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  const letters = local.replace(/[^a-zA-Z0-9]/g, '');
  return (letters.slice(0, 2) || 'U').toUpperCase();
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export function UserAvatarMenu({
  user,
  hasByok,
  onOpenByok,
  onSignOut,
  onCacheCleared,
}: UserAvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<LocalMediaUsage>({ count: 0, totalBytes: 0 });
  const [clearing, setClearing] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const initials = useMemo(() => getInitials(user.email), [user.email]);
  const usagePercent = useMemo(() => {
    if (!user.dailyLineLimit || user.dailyLineLimit <= 0) return 0;
    return Math.min(
      100,
      Math.round((user.dailyLinesUsed / user.dailyLineLimit) * 100),
    );
  }, [user.dailyLinesUsed, user.dailyLineLimit]);

  useEffect(() => {
    if (!open) return;

    let active = true;
    void getLocalMediaUsage().then((info) => {
      if (active) setUsage(info);
    });

    const handleClickOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleClearCache = async () => {
    setClearing(true);
    try {
      await clearAllLocalVideos();
      setUsage({ count: 0, totalBytes: 0 });
      setOpen(false);
      onCacheCleared?.();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div ref={rootRef} className="relative pl-1 ml-1 border-l border-outline-variant">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Mở menu tài khoản"
        aria-expanded={open}
        aria-haspopup="menu"
        className={`h-8 w-8 rounded-full font-heading text-xs font-bold flex items-center justify-center transition-all cursor-pointer select-none ${
          open
            ? 'bg-primary text-primary-foreground ring-2 ring-primary/40 ring-offset-2 ring-offset-surface-low'
            : 'bg-primary-container text-primary ring-1 ring-primary/40 hover:ring-primary'
        }`}
      >
        {initials}
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-68 rounded-2xl bg-surface-container border border-outline-variant shadow-2xl p-2 z-50"
        >
          {/* User Identity Header */}
          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-surface-low">
            <div className="h-9 w-9 rounded-full bg-primary text-primary-foreground font-heading text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-on-surface truncate">
                {user.email.split('@')[0]}
              </p>
              <p
                className="text-[11px] text-on-surface-variant truncate"
                title={user.email}
              >
                {user.email}
              </p>
            </div>
          </div>

          {/* Daily Quota Summary */}
          <div className="px-2.5 py-2.5 space-y-1.5 border-b border-outline-variant/60">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 text-on-surface-variant">
                <Sparkles className="h-3 w-3 text-primary" />
                Hạn mức hôm nay
              </span>
              <span className="font-mono text-on-surface tabular-nums">
                {user.dailyLinesUsed}/{user.dailyLineLimit}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-surface-highest overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          </div>

          {/* Local Browser Video Cache */}
          <div className="px-2.5 py-2 border-b border-outline-variant/60 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-on-surface-variant">
                <HardDrive className="h-3 w-3 text-sky-accent" />
                Cache video (tối đa 5)
              </span>
              <span className="font-mono text-on-surface tabular-nums">
                {usage.count} · {formatBytes(usage.totalBytes)}
              </span>
            </div>
            <button
              type="button"
              role="menuitem"
              disabled={clearing || usage.count === 0}
              onClick={() => void handleClearCache()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-surface-high py-1.5 px-2 text-[11px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Trash2 className="h-3 w-3 text-on-surface-variant" />
              {clearing ? 'Đang gỡ...' : 'Gỡ video cache'}
            </button>
          </div>

          {/* Actions */}
          <div className="pt-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenByok();
              }}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-on-surface hover:bg-surface-high transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                Quản lý BYOK Key
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  hasByok
                    ? 'bg-primary-container text-primary'
                    : 'bg-surface-high text-on-surface-variant'
                }`}
              >
                {hasByok ? 'Đã gắn' : 'Trống'}
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-coral hover:bg-coral-container/30 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Đăng xuất
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
