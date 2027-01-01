(async function () {
  const handle = new URLSearchParams(window.location.search).get('handle') || '';
  const status = document.getElementById('status');
  if (!/^[a-z0-9_]{1,15}$/i.test(handle)) { status.textContent = 'Profile not found'; return; }
  const apiBase = (window.FIGMA_API_BASE || (['127.0.0.1', 'localhost'].includes(location.hostname) ? 'http://127.0.0.1:8080' : location.origin)).replace(/\/+$/, '');
  try {
    const response = await fetch(`${apiBase}/v1/community/profiles/${encodeURIComponent(handle)}`, { credentials: 'omit' });
    if (!response.ok) throw new Error(response.status === 404 ? 'Profile not found' : 'Could not load this profile. Please try again.');
    const profile = await response.json();
    document.getElementById('name').textContent = profile.display_name;
    document.getElementById('handle').textContent = `@${profile.handle}`;
    const avatar = document.getElementById('avatar');
    avatar.textContent = (profile.display_name || profile.handle).slice(0, 1).toUpperCase();
    if (profile.avatar_url && /^(https?:\/\/|data:image\/)/i.test(profile.avatar_url)) {
      const image = new Image(); image.alt = ''; image.referrerPolicy = 'no-referrer';
      image.onload = () => avatar.replaceChildren(image); image.src = profile.avatar_url;
    }
    document.title = `${profile.display_name} (@${profile.handle}) · Figmig`;
    document.getElementById('profile').hidden = false;
    status.hidden = true;
  } catch (error) { status.textContent = error.message || 'Could not load this profile'; }
})();
