export interface AvatarProfile { id: string; name: string; url: string }
export async function uploadAvatar(request: (url: string, init: RequestInit) => Promise<Response>, file: File, signal: AbortSignal): Promise<AvatarProfile> {
  const form = new FormData(); form.append('file', file, file.name || 'avatar.png');
  const response = await request('/v1/me/avatar', { method: 'POST', body: form, signal });
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(typeof data?.message === 'string' && data.message ? data.message
    : response.status === 429 ? 'Too many uploads. Please wait a moment and try again.' : "Couldn't upload your avatar. Please try again.");
  if (typeof data?.id !== 'string' || typeof data.avatar_url !== 'string' || !data.avatar_url) throw new Error('Could not read your updated profile. Reopen Settings to check your avatar.');
  return { id: data.id, name: typeof data.display_name === 'string' ? data.display_name : '', url: data.avatar_url };
}
