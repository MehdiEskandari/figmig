const paths = {
  filter: 'M3.5 3.5a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 .354.854L9 7.207V11a.5.5 0 0 1-.276.447l-2 1A.5.5 0 0 1 6 12V7.207L2.646 3.854A.5.5 0 0 1 3 3.5zm1.707.5L7 5.793V11.19l1-.5V5.793L9.793 4z',
  add: 'M7.5 3a.5.5 0 0 1 1 0v4.5H13a.5.5 0 0 1 0 1H8.5V13a.5.5 0 0 1-1 0V8.5H3a.5.5 0 0 1 0-1h4.5z',
  close: 'M3.646 3.646a.5.5 0 0 1 .708 0L8 7.293l3.646-3.647a.5.5 0 0 1 .708.708L8.707 8l3.647 3.646a.5.5 0 0 1-.708.708L8 8.707l-3.646 3.647a.5.5 0 0 1-.708-.708L7.293 8 3.646 4.354a.5.5 0 0 1 0-.708',
  more: 'M3 7a1 1 0 1 1 0 2 1 1 0 0 1 0-2m5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2m5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2',
  down: 'M5.646 6.146a.5.5 0 0 1 .708 0L8 7.793l1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708',
} as const;
export function VersionHistoryIcon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={paths[name]} /></svg>;
}
