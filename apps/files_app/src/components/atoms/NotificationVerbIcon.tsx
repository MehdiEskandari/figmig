export function NotificationVerbIcon({ kind }: { kind: string }) {
  const glyph = kind === 'document_shared' || kind === 'workspace_member_added'
    ? <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    : kind === 'document_edit_requested'
      ? <><path d="M2.5 9.5h2l5-5-2-2-5 5v2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /><path d="m6.8 3.2 2 2" stroke="currentColor" strokeWidth="1.2" /></>
      : kind === 'document_edit_request_approved' || kind === 'seat_request_approved'
        ? <path d="M2.5 6.5L5 9l4.5-5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        : kind === 'document_edit_request_denied' || kind === 'seat_request_denied'
          ? <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null;
  return glyph && <span className="notifications-item-verb-icon"><svg viewBox="0 0 12 12" fill="none">{glyph}</svg></span>;
}
