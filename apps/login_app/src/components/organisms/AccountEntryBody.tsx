import { Button } from '@figmig/ui';
import type { EntryState } from '../../features/account-entry/types';
const pendingNote = 'برای تأیید ایمیل، صندوق ورودی خود را بررسی کنید. اگر لینکی نرسیده است، همین‌جا لینک جدید بخواهید.';
export function AccountEntryBody({ state: s }: { state: EntryState }) {
  const busy = !!s.busy;
  const back = (label = 'بازگشت به خانه') => <Button className="btn btn-secondary" disabled={busy} onClick={s.back}>{label}</Button>;
  const retry = <Button className="btn btn-primary" aria-disabled={busy || undefined} onClick={() => void s.retry()}>تلاش دوباره</Button>;
  if (s.phase === 'loading' || s.phase === 'redirecting') return <div className="skeleton-stack" aria-busy="true" aria-label="در حال بارگذاری"><span className="skeleton skeleton-line-1"/><span className="skeleton skeleton-line-2"/><span className="skeleton skeleton-line-3"/></div>;
  if (s.phase === 'unavailable') return <>
    <h2 id="entry-title" className="invite-title">این دعوت در دسترس نیست</h2>
    <p className="invite-meta">ممکن است منقضی شده، لغو شده یا قبلاً پذیرفته شده باشد. از فردی که شما را دعوت کرده، یک لینک جدید بخواهید.</p>
    <div id="invite-actions">{back()}</div>
  </>;
  if (s.phase === 'preview-error') return <>
    <h2 id="entry-title" className="invite-title">دسترسی به سرور ممکن نشد</h2>
    <p className="invite-meta">اتصال شما مشکل دارد یا سرور فعلاً پاسخ نمی‌دهد. لطفاً دوباره تلاش کنید.</p>
    <div id="invite-actions">{retry}{back()}</div>
  </>;
  if (s.phase === 'verification-retry') return <>
    <h2 id="entry-title" className="invite-title">تأیید ایمیل فعلاً انجام نشد</h2>
    <p className="invite-meta">اتصال شما مشکل دارد یا سرور فعلاً پاسخ نمی‌دهد. اعتبار لینک در این برگه محفوظ مانده است.</p>
    <div id="invite-actions">{retry}{back('انصراف')}</div>
  </>;
  if (s.phase === 'verification-pending') return <>
    <h2 id="entry-title" className="invite-title">ایمیل خود را تأیید کنید</h2>
    <p className="invite-meta">{s.note || pendingNote}</p>
    <p className="invite-meta">اگر ایمیل را پیدا نکردید، پوشهٔ هرزنامه را بررسی کنید یا لینک جدید بخواهید.</p>
    <div id="invite-actions">
      <Button className="btn btn-primary" data-role="verification-resend" aria-disabled={busy || undefined} onClick={() => void s.resend()}>{s.busy === 'resend' ? 'در حال ارسال...' : 'ارسال دوبارهٔ ایمیل'}</Button>
      {back('فعلاً بعداً')}
      {s.note && <Button className="entry-account-switch" disabled={busy} onClick={s.switchAccount}>ورود با حساب دیگر</Button>}
    </div>
  </>;
  if (s.phase === 'already-member') return <>
    <h2 id="entry-title" className="invite-title">شما قبلاً عضو <strong>{s.preview?.workspaceName || 'این فضای کاری'}</strong> هستید.</h2>
    <p className="invite-meta">نیازی به پذیرفتن مجدد نیست — یکراست به فضای کاری بروید.</p>
    <div id="invite-actions"><Button className="btn btn-primary" onClick={s.enterWorkspace}>رفتن به فضای کاری</Button></div>
  </>;
  if (s.phase === 'session-changed') return <>
    <h2 id="entry-title" className="invite-title">حساب فعال تغییر کرده است</h2>
    <p className="invite-meta">برای ادامه با حساب موردنظر، لینک دعوت یا تأیید ایمیل را دوباره باز کنید.</p>
    <div id="invite-actions">{back()}</div>
  </>;
  if (s.phase === 'success') return <h2 id="entry-title" className="invite-title">در حال ادامه...</h2>;
  const preview = s.preview;
  if (!preview) return null;
  return <>
    <h2 id="entry-title" className="invite-title">شما به فضای کاری <strong>{preview.workspaceName}</strong> دعوت شده‌اید</h2>
    {preview.inviter && <p className="invited-by">دعوت‌کننده: <strong>{preview.inviter}</strong></p>}
    <p className="invite-meta">نقش: <span className="pill">{preview.role}</span></p>
    {preview.recipientHint && <p className="invite-meta">ایمیل مقصد: <strong>{preview.recipientHint}</strong></p>}
    {preview.isPublic && <p className="public-notice">این یک لینک دعوت عمومی است — هرکسی که آن را داشته باشد می‌تواند بپیوندد.</p>}
    <p className="accept-hint">پس از پذیرفتن، با نقش <strong>{preview.role}</strong> اضافه می‌شوید. هر زمان بخواهید می‌توانید از تنظیمات خارج شوید.</p>
    <div id="invite-actions"><Button className="btn btn-primary" data-role="primary" aria-disabled={busy || undefined} onClick={() => void s.accept()}>{s.busy === 'accept' ? <><span className="spinner" aria-hidden="true"/><span>در حال پذیرفتن...</span></> : 'پذیرفتن دعوت'}</Button>{back('انصراف')}</div>
  </>;
}
