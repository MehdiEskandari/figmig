function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function makePrototypeFeatures(prompt = '') {
  const value = String(prompt || '').toLowerCase();
  return {
    responsive: /responsive|mobile|desktop|screen|viewport/.test(value),
    hover: /hover|lift|glow|highlight/.test(value),
    click: /click|tap|toggle|button|interactive/.test(value),
    animate: /animate|animation|motion|spin|pulse|float|move/.test(value),
    dark: /dark|night|black background/.test(value),
  };
}

export function makePrototypeDocument({ name = 'Figmig selection', svgMarkup = '', cssCode = '', prompt = '' } = {}) {
  const features = makePrototypeFeatures(prompt);
  const safeName = escapeHtml(name);
  const safePrompt = escapeHtml(String(prompt || '').trim() || 'Interactive prototype generated from the selected design.');
  const surfaceBackground = features.dark ? '#111318' : '#f5f5f5';
  const cardBackground = features.dark ? '#1d2028' : '#ffffff';
  const textColor = features.dark ? '#f5f7fb' : '#202124';
  const responsiveRule = features.responsive
    ? 'width:min(92vw, 960px); min-height:min(78vh, 720px);'
    : 'width:min(82vw, 760px); min-height:min(68vh, 560px);';
  const hoverRule = features.hover
    ? '.prototype-artifact:hover { transform:translateY(-6px) scale(1.02); box-shadow:0 24px 70px rgba(0,0,0,.24); }'
    : '';
  const animationRule = features.animate
    ? '.prototype-artifact { animation:make-float 2.8s ease-in-out infinite alternate; } @keyframes make-float { to { transform:translateY(-10px) rotate(.75deg); } }'
    : '';
  const clickRule = features.click
    ? '.prototype-artifact.is-active { outline:3px solid #7c5cff; transform:scale(1.035); }'
    : '';
  const runtime = features.click
    ? `<script>document.querySelector('.prototype-artifact')?.addEventListener('click',event=>event.currentTarget.classList.toggle('is-active'));<\/script>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${safeName} prototype</title>
  <style>
    * { box-sizing:border-box; }
    body { margin:0; min-height:100vh; display:grid; place-items:center; padding:32px; background:${surfaceBackground}; color:${textColor}; font-family:Inter,ui-sans-serif,system-ui,sans-serif; }
    .prototype-shell { ${responsiveRule} display:grid; place-items:center; gap:24px; padding:clamp(24px,6vw,72px); border:1px solid rgba(127,127,127,.22); border-radius:28px; background:${cardBackground}; box-shadow:0 28px 90px rgba(0,0,0,.16); overflow:hidden; }
    .prototype-artifact { display:grid; place-items:center; max-width:100%; transition:transform .24s ease,box-shadow .24s ease,outline-color .2s ease; border-radius:18px; cursor:${features.click ? 'pointer' : 'default'}; }
    .prototype-artifact > svg { display:block; max-width:100%; height:auto; }
    .prototype-context { max-width:620px; text-align:center; }
    .prototype-context strong { display:block; margin-bottom:6px; font-size:14px; }
    .prototype-context span { font-size:12px; line-height:1.5; opacity:.62; }
    ${hoverRule}
    ${animationRule}
    ${clickRule}
    @media (max-width:640px) { body { padding:12px; } .prototype-shell { width:100%; min-height:calc(100vh - 24px); border-radius:20px; padding:24px; } }
    /* Selected-layer handoff\n${String(cssCode || '').replace(/\*\//g, '* /')}\n*/
  </style>
</head>
<body>
  <main class="prototype-shell">
    <div class="prototype-artifact" role="img" aria-label="${safeName}">${svgMarkup}</div>
    <div class="prototype-context"><strong>${safeName}</strong><span>${safePrompt}</span></div>
  </main>
  ${runtime}
</body>
</html>`;
}
