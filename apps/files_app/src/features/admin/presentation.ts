export function formatAdminLastActive(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "Never";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Never";
  const delta = Math.max(0, now - ts);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  // Task 288/295 — `last_seen_at` is touched by the throttled
  // middleware on every authenticated request, so a delta under one
  // minute means the user is actively making API calls right now.
  // Collapse that into the literal "Online" so the People row matches
  // the green pulse dot rendered next to the name.
  if (delta < minute) {
    return "Online";
  }
  if (delta < hour) {
    const m = Math.max(1, Math.floor(delta / minute));
    return m === 1 ? "1 minute ago" : `${m} minutes ago`;
  }
  if (delta < day) {
    const h = Math.floor(delta / hour);
    return h === 1 ? "1 hour ago" : `${h} hours ago`;
  }
  if (delta < week) {
    const d = Math.floor(delta / day);
    return d === 1 ? "1 day ago" : `${d} days ago`;
  }
  if (delta < month) {
    const w = Math.floor(delta / week);
    return w === 1 ? "1 week ago" : `${w} weeks ago`;
  }
  const mo = Math.max(1, Math.floor(delta / month));
  return mo === 1 ? "1 month ago" : `${mo} months ago`;
}


export function adminAvatarTone(name: string) {
  const tones = ["red", "blue", "green", "purple", "orange", "teal"];
  const s = String(name || "?");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return tones[Math.abs(h) % tones.length];
}


const ADMIN_ACTIVITY_ACTION_LABELS: Record<string, string> = {
  "member.added": "Added a member",
  "member.invited": "Invited a member",
  "member.removed": "Removed a member",
  "member.role_changed": "Changed a member's role",
  "document.created": "Created a document",
  "document.imported": "Imported a document",
  "document.duplicated": "Duplicated a document",
  "document.updated": "Updated a document",
  "document.trashed": "Trashed a document",
  "document.restored": "Restored a document",
  "document.purged": "Purged a document",
  "document.thumbnail_refreshed": "Refreshed a thumbnail",
  "document.version_restored": "Restored a document version",
  "share.granted": "Granted document access",
  "share.revoked": "Revoked document access",
  "workspace.created": "Created the workspace",
  "workspace.updated": "Updated workspace settings",
  "workspace.deleted": "Deleted the workspace",
  "workspace.logo_updated": "Updated the team avatar",
  "workspace.docs_reordered": "Reordered documents",
  "workspace.trash_emptied": "Emptied trash",
};

export function humanizeAdminActivityAction(action: string) {
  if (Object.hasOwn(ADMIN_ACTIVITY_ACTION_LABELS, action)) return ADMIN_ACTIVITY_ACTION_LABELS[action];
  if (!action) return "Unknown action";
  // Fallback: turn "noun.verb_thing" into "Verb thing (noun)".
  const parts = String(action).split('.');
  const verb = (parts[1] || parts[0] || '').replace(/_/g, ' ');
  const cap = verb.charAt(0).toUpperCase() + verb.slice(1);
  return parts[0] && parts[1] ? `${cap} (${parts[0]})` : cap;
}


export function adminDateTitle(value: string | null | undefined) {
  if (!value) return '';
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? '' : new Date(timestamp).toLocaleString();
}
