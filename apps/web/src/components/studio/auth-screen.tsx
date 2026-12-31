'use client';

import {
  AudioLines,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '@/lib/api-client';
import {
  clearRememberedCredentials,
  loadRememberedCredentials,
  saveRememberedCredentials,
} from '@/lib/auth-storage';
import type { AuthResponse } from '@/lib/types';
import { BuSubLogo } from './busub-logo';

interface AuthScreenProps {
  onAuthenticated: (session: AuthResponse, rememberMe: boolean) => void;
  initialNotice?: string | null;
}

export function AuthScreen({ onAuthenticated, initialNotice }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [hasSavedCredentials, setHasSavedCredentials] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialNotice ?? null);

  useEffect(() => {
    let cancelled = false;
    void loadRememberedCredentials().then((creds) => {
      if (cancelled || !creds) return;
      setEmail(creds.email);
      setPassword(creds.password);
      setRememberMe(true);
      setHasSavedCredentials(Boolean(creds.email && creds.password));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const session =
        mode === 'login'
          ? await apiClient.login(trimmedEmail, password)
          : await apiClient.register(trimmedEmail, password);
      if (rememberMe) {
        await saveRememberedCredentials(trimmedEmail, password);
      } else {
        await clearRememberedCredentials();
      }
      onAuthenticated(session, rememberMe);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : 'Không thể xác thực tài khoản.';
      if (raw.toLowerCase().includes('invalid email or password')) {
        setError('Email hoặc mật khẩu chưa chính xác.');
      } else if (raw.toLowerCase().includes('already registered')) {
        setError('Email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập.');
      } else {
        setError(raw);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-surface text-on-surface flex items-center justify-center p-3 sm:p-4 lg:p-8 relative overflow-hidden">
      {/* Subtle ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 -left-40 h-[420px] w-[420px] rounded-full bg-primary/10 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-48 -right-40 h-[460px] w-[460px] rounded-full bg-sky-accent/8 blur-[130px]"
      />

      <div className="relative z-10 w-full max-w-[980px] grid grid-cols-1 lg:grid-cols-12 rounded-2xl bg-surface-low border border-outline-variant overflow-hidden shadow-2xl">
        {/* Left brand showcase (Desktop only — mobile stays ultra-compact above the fold) */}
        <div className="hidden lg:flex lg:col-span-6 p-8 lg:p-10 bg-surface-lowest border-r border-outline-variant flex-col justify-between gap-8">
          <div className="space-y-6">
            <BuSubLogo
              size="lg"
              subtitle="Studio dịch phụ đề Trung → Việt cho Creator"
            />

            <div className="space-y-3">
              <h1 className="font-heading text-3xl lg:text-[34px] font-bold leading-tight tracking-tight text-on-surface text-balance">
                Biến video Trung Quốc thành nội dung Việt chuyên nghiệp.
              </h1>
              <p className="text-sm text-on-surface-variant leading-relaxed text-pretty">
                Kéo thả MP4 trực tiếp trên trình duyệt — tự động tách lời bằng Whisper,
                dịch theo ngữ cảnh bằng Gemini, che hardsub gốc và xuất video chuẩn CapCut.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-surface-low border border-outline-variant/70">
                <div className="h-8 w-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                  <AudioLines className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-on-surface">
                    Giữ video 100% cục bộ
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    Chỉ trích xuất audio 16kHz nhẹ bằng ffmpeg.wasm để tách sub siêu nhanh.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-surface-low border border-outline-variant/70">
                <div className="h-8 w-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-on-surface">
                    Dịch theo ngữ cảnh & Glossary
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    Cách ly timestamp tuyệt đối, đồng nhất xưng hô nhân vật suốt cả series.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-surface-low border border-outline-variant/70">
                <div className="h-8 w-8 rounded-lg bg-primary-container text-primary flex items-center justify-center shrink-0">
                  <Subtitles className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-on-surface">
                    Che sub mờ & Xuất Burn-in MP4
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    Tự tạo hộp mờ che sub gốc, preset TikTok/Douyin 1-click, lồng tiếng AI.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-on-surface-variant">
            <ShieldCheck className="h-4 w-4 text-success shrink-0" />
            <span>Hỗ trợ BYOK — API Key của bạn chỉ lưu ở trình duyệt, không lưu lên server.</span>
          </div>
        </div>

        {/* Right auth form */}
        <div className="lg:col-span-6 p-5 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div className="w-full max-w-sm mx-auto space-y-5 sm:space-y-6">
            {/* Compact mobile brand header */}
            <div className="flex flex-col items-center text-center gap-2 lg:hidden">
              <BuSubLogo
                size="md"
                subtitle="Studio dịch sub & lồng tiếng AI"
              />
            </div>

            <div className="space-y-1.5 text-center lg:text-left">
              <h2 className="font-heading text-xl sm:text-2xl font-bold text-on-surface">
                {mode === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản BuSub'}
              </h2>
              <p className="text-sm text-on-surface-variant">
                {mode === 'login'
                  ? 'Đăng nhập để truy cập dự án và không gian biên tập của bạn.'
                  : 'Đăng ký miễn phí để bắt đầu tách & dịch phụ đề ngay.'}
              </p>
            </div>

            {/* Pill Tab Switch */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-surface-container border border-outline-variant">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Đăng ký
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-coral/40 bg-coral-container/40 px-3.5 py-2.5 text-xs text-on-coral-container"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  Email
                </span>
                <div className="relative">
                  <Mail className="h-4 w-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="creator@busub.vn"
                    className="w-full rounded-lg bg-surface-high border border-outline-variant pl-9 pr-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary"
                  />
                </div>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  Mật khẩu
                </span>
                <div className="relative">
                  <Lock className="h-4 w-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    required
                    autoComplete={
                      mode === 'login' ? 'current-password' : 'new-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full rounded-lg bg-surface-high border border-outline-variant pl-9 pr-10 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-on-surface-variant hover:text-on-surface cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </label>

              {mode === 'register' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-on-surface-variant">
                    Xác nhận mật khẩu
                  </span>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="confirmPassword"
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu"
                      className="w-full rounded-lg bg-surface-high border border-outline-variant pl-9 pr-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary"
                    />
                  </div>
                </label>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRememberMe(checked);
                      if (!checked && hasSavedCredentials) {
                        void clearRememberedCredentials();
                        setHasSavedCredentials(false);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
                  />
                  <span>Ghi nhớ mật khẩu</span>
                </label>

                {mode === 'login' && hasSavedCredentials ? (
                  <button
                    type="button"
                    onClick={() => {
                      void clearRememberedCredentials();
                      setHasSavedCredentials(false);
                      setPassword('');
                      setRememberMe(false);
                    }}
                    className="text-[11px] text-on-surface-variant hover:text-coral transition-colors cursor-pointer"
                  >
                    Xóa mật khẩu đã nhớ
                  </button>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-full bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer mt-2"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === 'login' ? 'Đăng nhập vào BuSub' : 'Đăng ký & Bắt đầu'}
              </button>
            </form>

            <p className="text-center text-xs text-on-surface-variant">
              {mode === 'login' ? 'Chưa có tài khoản?' : 'Đã có tài khoản?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setMode((prev) => (prev === 'login' ? 'register' : 'login'));
                  setError(null);
                }}
                className="text-primary font-semibold hover:underline cursor-pointer"
              >
                {mode === 'login' ? 'Đăng ký ngay' : 'Đăng nhập'}
              </button>
            </p>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-on-surface-variant/85 pt-1 lg:hidden">
              <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
              <span>Video 100% cục bộ · BYOK an toàn</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
