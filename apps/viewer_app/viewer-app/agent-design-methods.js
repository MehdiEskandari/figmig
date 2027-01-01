const method = (definition) => Object.freeze({
  ...definition,
  principles: Object.freeze([...(definition.principles || [])]),
  avoid: Object.freeze([...(definition.avoid || [])]),
  researchSources: Object.freeze((definition.researchSources || []).map((source) => Object.freeze({ ...source }))),
  referenceImages: Object.freeze((definition.referenceImages || []).map((source) => Object.freeze({ ...source }))),
});

export const AGENT_DESIGN_METHODS = Object.freeze([
  method({
    id: 'adaptive',
    label: 'Adaptive',
    shortLabel: 'Adaptive',
    description: 'Choose the strongest method for the brief',
    intent: 'Infer the product, audience, content density, and desired emotional tone before selecting a visual direction.',
    principles: [
      'Name the chosen direction internally before composing and keep it consistent across the full selection.',
      'Prioritize task clarity, information hierarchy, responsive behavior, and accessibility before decorative novelty.',
      'Use the reference catalog as comparative evidence; synthesize recurring principles instead of copying one shot.',
    ],
    avoid: ['Mixing several unrelated aesthetics', 'Following a trend that conflicts with the product task'],
    researchSources: [
      { label: 'Dribbble design inspiration', url: 'https://dribbble.com/tags/design-inspiration', note: 'Broad cross-category composition evidence.' },
      { label: 'Dribbble modern web design', url: 'https://dribbble.com/tags/modern-web-design', note: 'Contemporary product and marketing layout evidence.' },
      { label: 'Dribbble mobile app design', url: 'https://dribbble.com/tags/mobile-app-design', note: 'Mobile interaction and compact hierarchy evidence.' },
    ],
    referenceImages: [
      { id: 'modern-museum', enabled: true, title: 'Modern art museum website', sourceUrl: 'https://dribbble.com/tags/modern-web-design', imageUrl: 'https://cdn.dribbble.com/userupload/46880875/file/f5c99c24e570719d283cedf7e4add890.png?resize=420x&vertical=center' },
      { id: 'minimal-profile-card', enabled: true, title: 'Minimal profile card', sourceUrl: 'https://dribbble.com/tags/minimal', imageUrl: 'https://cdn.dribbble.com/userupload/43340767/file/original-16d08bd1b355d0ba8118a7d3090c5905.png?resize=420x&vertical=center' },
      { id: 'product-erp-dashboard', enabled: true, title: 'Enterprise ERP analytics dashboard', sourceUrl: 'https://dribbble.com/tags/enterprise-dashboard', imageUrl: 'https://cdn.dribbble.com/userupload/44829561/file/still-5b0e8561b0651fb5f996253014c24609.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'modern',
    label: 'Modern',
    shortLabel: 'Modern',
    description: 'Contemporary, polished, product-led',
    intent: 'Create a current product experience with a decisive type scale, modular composition, restrained depth, and one coherent accent system.',
    principles: [
      'Use a strong hero or primary task area followed by modular, clearly differentiated sections.',
      'Combine generous whitespace with purposeful density; use bento structures only when they improve scanning.',
      'Prefer crisp type, controlled radii, restrained gradients, and a small number of intentional depth cues.',
    ],
    avoid: ['Generic glassmorphism everywhere', 'Decorative blobs without information value', 'Tiny cards floating in oversized containers'],
    researchSources: [
      { label: 'Modern Web Design', url: 'https://dribbble.com/tags/modern-web-design', note: 'Reviewed examples including Granola.gg, Haven, Link.ai, and Promoto.' },
      { label: 'Modern Website', url: 'https://dribbble.com/tags/modern-website', note: 'Landing-page, SaaS, fintech, and responsive composition evidence.' },
      { label: 'Modern App', url: 'https://dribbble.com/tags/modern-app', note: 'Contemporary application shell and interaction evidence.' },
    ],
    referenceImages: [
      { id: 'modern-granola', enabled: true, title: 'Granola.gg website', sourceUrl: 'https://dribbble.com/tags/modern-web-design', imageUrl: 'https://cdn.dribbble.com/userupload/43926214/file/original-4af79f14ab561b825e0c9d427a69dab7.png?resize=420x&vertical=center' },
      { id: 'modern-contact-form', enabled: true, title: 'Minimal contact form', sourceUrl: 'https://dribbble.com/tags/modern-web-design', imageUrl: 'https://cdn.dribbble.com/userupload/44490318/file/ccd99213679e7a43c98033b0978c587a.png?resize=420x&vertical=center' },
      { id: 'modern-museum', enabled: true, title: 'Modern art museum website', sourceUrl: 'https://dribbble.com/tags/modern-web-design', imageUrl: 'https://cdn.dribbble.com/userupload/46880875/file/f5c99c24e570719d283cedf7e4add890.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'minimal',
    label: 'Minimal',
    shortLabel: 'Minimal',
    description: 'Quiet, precise, and content-first',
    intent: 'Reduce the interface to the fewest meaningful visual decisions while preserving warmth, usability, and clear hierarchy.',
    principles: [
      'Let typography, alignment, and whitespace carry hierarchy before introducing additional surfaces.',
      'Use a restrained palette and repeat a small spacing scale with high precision.',
      'Remove redundant containers, borders, labels, and decoration while keeping affordances explicit.',
    ],
    avoid: ['Low-contrast gray-on-gray text', 'Whitespace without structure', 'Removing labels that users need'],
    researchSources: [
      { label: 'Minimal', url: 'https://dribbble.com/tags/minimal', note: 'Large cross-platform collection used to compare reduction, spacing, and hierarchy.' },
      { label: 'Minimal App', url: 'https://dribbble.com/tags/minimal-app', note: 'Compact application layouts and restrained control styling.' },
      { label: 'Minimal editorial search', url: 'https://dribbble.com/search/minimal%20editorial%20design', note: 'Typography-led layouts that remain readable and functional.' },
    ],
    referenceImages: [
      { id: 'minimal-social-landing', enabled: true, title: 'Social media management landing page', sourceUrl: 'https://dribbble.com/tags/minimal', imageUrl: 'https://cdn.dribbble.com/userupload/44389199/file/still-d85989d349ea331a805fc100d4ccb928.png?resize=420x&vertical=center' },
      { id: 'minimal-profile-card', enabled: true, title: 'Minimal profile card', sourceUrl: 'https://dribbble.com/tags/minimal', imageUrl: 'https://cdn.dribbble.com/userupload/43340767/file/original-16d08bd1b355d0ba8118a7d3090c5905.png?resize=420x&vertical=center' },
      { id: 'minimal-world-clock', enabled: true, title: 'World clock mobile app', sourceUrl: 'https://dribbble.com/tags/minimal-app', imageUrl: 'https://cdn.dribbble.com/userupload/44875217/file/47e605d31539b71fe592bd4456730ff5.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'editorial',
    label: 'Editorial',
    shortLabel: 'Editorial',
    description: 'Typography-led, narrative, and grid-aware',
    intent: 'Turn content into a paced narrative using a disciplined grid, chapter hierarchy, expressive type, and deliberate image rhythm.',
    principles: [
      'Establish headline, deck, body, caption, and metadata roles with visibly different scale and rhythm.',
      'Use rules, columns, section numbers, and controlled asymmetry to guide reading order.',
      'Treat whitespace and imagery as narrative pacing, not empty decoration.',
    ],
    avoid: ['Magazine styling without a reading order', 'Too many typefaces', 'Asymmetry that breaks alignment or responsiveness'],
    researchSources: [
      { label: 'Editorial Website', url: 'https://dribbble.com/tags/editorial-website', note: 'Reviewed cinematic, studio, culture, and story-led website compositions.' },
      { label: 'Editorial Design', url: 'https://dribbble.com/tags/editorial-design', note: 'Typography, pacing, sectional rhythm, and image-crop evidence.' },
      { label: 'Editorial Web Design', url: 'https://dribbble.com/tags/editorial-web-design', note: 'Digital editorial grid and responsive storytelling evidence.' },
    ],
    referenceImages: [
      { id: 'editorial-visual-record', enabled: true, title: 'Visual Record cinematic production concept', sourceUrl: 'https://dribbble.com/tags/editorial-website', imageUrl: 'https://cdn.dribbble.com/userupload/48096139/file/still-c7f411482b0a0ac24aedd673ce39a9d2.png?resize=420x&vertical=center' },
      { id: 'editorial-symata', enabled: true, title: 'Symata creative studio landing page', sourceUrl: 'https://dribbble.com/tags/editorial-website', imageUrl: 'https://cdn.dribbble.com/userupload/47705125/file/0b0f8d29f8e00cd100aebcebb802a1cd.png?resize=420x&vertical=center' },
      { id: 'editorial-museum', enabled: true, title: 'Modern art museum exhibition landing page', sourceUrl: 'https://dribbble.com/tags/editorial-website', imageUrl: 'https://cdn.dribbble.com/userupload/46447763/file/d395a3704496ef9eb17d596664a2b804.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'premium',
    label: 'Premium',
    shortLabel: 'Premium',
    description: 'Refined, spacious, and image-conscious',
    intent: 'Create a high-trust, high-value presentation with controlled contrast, exceptional spacing, and restrained material cues.',
    principles: [
      'Use large margins, confident typography, strong image crops, and a limited material palette.',
      'Make every decorative choice reinforce craft, provenance, or product value.',
      'Prefer subtle transitions, borders, and tonal layers over excessive glow or shadow.',
    ],
    avoid: ['Gold gradients as a shortcut for luxury', 'Unreadably thin type', 'Excess ornament or weak conversion hierarchy'],
    researchSources: [
      { label: 'Luxury Website', url: 'https://dribbble.com/tags/luxury-website', note: 'Reviewed real-estate, hospitality, wine, jewelry, and product examples.' },
      { label: 'Luxury Landing Page', url: 'https://dribbble.com/tags/luxury-landing-page', note: 'High-value hero composition and product presentation evidence.' },
      { label: 'Premium Website', url: 'https://dribbble.com/tags/premium-website', note: 'Restrained surface, typography, and art-direction evidence.' },
    ],
    referenceImages: [
      { id: 'premium-ocean-shark', enabled: true, title: 'Luxury real-estate and architecture website', sourceUrl: 'https://dribbble.com/shots/25951493-Luxury-Real-Estate-Architecture-Website', imageUrl: 'https://cdn.dribbble.com/userupload/43081346/file/original-143b9c87912b092265f5ad645faf7db3.png?resize=752x&vertical=center' },
      { id: 'premium-vinewinner', enabled: true, title: 'AI-powered wine website', sourceUrl: 'https://dribbble.com/tags/luxury-website', imageUrl: 'https://cdn.dribbble.com/userupload/45890877/file/still-59f0ec50b6089d5732f2dc2637f1940c.png?resize=420x&vertical=center' },
      { id: 'premium-luxury-landing', enabled: true, title: 'Luxury landing page', sourceUrl: 'https://dribbble.com/tags/luxury-landing-page', imageUrl: 'https://cdn.dribbble.com/userupload/44577132/file/f24c78afeb8e5a6e4425873a2ee024d9.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'bold',
    label: 'Bold',
    shortLabel: 'Bold',
    description: 'Expressive, high-contrast, and memorable',
    intent: 'Use oversized hierarchy, assertive contrast, and one memorable compositional move while keeping the product legible and operable.',
    principles: [
      'Choose one dominant gesture: scale, color, framing, typography, or controlled asymmetry.',
      'Balance expressive moments with calm utility zones and predictable interaction patterns.',
      'Use hard edges, outlines, saturated color, or raw type only when they support the brand voice.',
    ],
    avoid: ['Every element competing for attention', 'Novelty that hides controls', 'Brutalism without spacing and accessibility discipline'],
    researchSources: [
      { label: 'Bold Website', url: 'https://dribbble.com/tags/bold-website', note: 'Reviewed fintech, fashion, agency, and entertainment compositions.' },
      { label: 'Neo Brutalism', url: 'https://dribbble.com/tags/neo-brutalism', note: 'Hard-edge surface, outline, color, and typography evidence.' },
      { label: 'Brutalism', url: 'https://dribbble.com/tags/brutalism', note: 'Expressive web and identity examples used to identify both strengths and failure patterns.' },
    ],
    referenceImages: [
      { id: 'bold-bank-io', enabled: true, title: 'Bank io fintech website', sourceUrl: 'https://dribbble.com/tags/bold-website', imageUrl: 'https://cdn.dribbble.com/userupload/11506662/file/original-6342672105f13d036db4e28bbea086ad.png?resize=420x&vertical=center' },
      { id: 'bold-jil-sander', enabled: true, title: 'Jil Sander minimalist fashion website', sourceUrl: 'https://dribbble.com/tags/bold-website', imageUrl: 'https://cdn.dribbble.com/userupload/14709234/file/original-f9dd93eb52f8db7d56f9db775eea2183.png?resize=420x&vertical=center' },
      { id: 'bold-iron-theory', enabled: true, title: 'Iron Theory neo-brutalist identity', sourceUrl: 'https://dribbble.com/tags/neo-brutalism', imageUrl: 'https://cdn.dribbble.com/userupload/45763236/file/still-2532ee11055b7e0fa656b401641f0c61.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'product',
    label: 'Product / Enterprise',
    shortLabel: 'Product',
    description: 'Task-first, scalable, and data-aware',
    intent: 'Design a reliable application surface that makes complex information scannable, actionable, and consistent at scale.',
    principles: [
      'Start from navigation, primary tasks, states, density, and data relationships before visual decoration.',
      'Use consistent table, card, chart, filter, and status patterns with an explicit spacing and type scale.',
      'Reserve color for hierarchy, state, and action; preserve strong keyboard, contrast, and responsive behavior.',
    ],
    avoid: ['Dashboard decoration without user decisions', 'Too many card styles', 'Low-information charts and ambiguous status color'],
    researchSources: [
      { label: 'Enterprise Dashboard', url: 'https://dribbble.com/tags/enterprise-dashboard', note: 'Reviewed ERP, risk, finance, operations, and analytics interfaces.' },
      { label: 'Dashboard Design', url: 'https://dribbble.com/tags/dashboard-design', note: 'Large evidence set for navigation, density, cards, tables, charts, and filters.' },
      { label: 'Mobile UX', url: 'https://dribbble.com/tags/mobile-ux', note: 'Compact workflows, progressive disclosure, and touch interaction evidence.' },
    ],
    referenceImages: [
      { id: 'product-erp-dashboard', enabled: true, title: 'Enterprise ERP analytics dashboard', sourceUrl: 'https://dribbble.com/tags/enterprise-dashboard', imageUrl: 'https://cdn.dribbble.com/userupload/44829561/file/still-5b0e8561b0651fb5f996253014c24609.png?resize=420x&vertical=center' },
      { id: 'product-cyber-risk', enabled: true, title: 'Cybersecurity risk management mobile app', sourceUrl: 'https://dribbble.com/tags/enterprise-dashboard', imageUrl: 'https://cdn.dribbble.com/userupload/45096173/file/75356714045170a6cfc06f68fe884c3f.png?resize=420x&vertical=center' },
      { id: 'product-hr-dashboard', enabled: true, title: 'HR management dashboard', sourceUrl: 'https://dribbble.com/tags/dashboard-design', imageUrl: 'https://cdn.dribbble.com/userupload/17362416/file/original-d98828c390b0c1897732ae1b001e914d.png?resize=420x&vertical=center' },
    ],
  }),
  method({
    id: 'file-language',
    label: 'Based on this design',
    shortLabel: 'This design',
    description: 'Check other pages and extend this file',
    intent: 'Infer the file\'s existing design language from sibling pages and extend it without introducing an unrelated aesthetic.',
    principles: [
      'Inspect fileEvidence before planning: repeated typography, colors, spacing, radii, surfaces, layout density, and component structure are primary evidence.',
      'Preserve recognizable design-system decisions while improving hierarchy, usability, responsive behavior, and consistency.',
      'If sibling pages conflict, prefer the most repeated coherent system and state the ambiguity in the response.',
    ],
    avoid: ['Inventing a new style before examining sibling pages', 'Copying an unrelated external shot', 'Preserving a repeated accessibility or layout defect'],
    requiresFileEvidence: true,
    researchSources: [
      { label: 'Current Figmig file', url: 'figmig://current-file/pages', note: 'Sibling pages, frames, tokens, type, spacing, and component structure supplied by the viewer.' },
      { label: 'Dribbble design inspiration', url: 'https://dribbble.com/tags/design-inspiration', note: 'Secondary comparison only; the current file remains authoritative.' },
    ],
  }),
]);

export function agentDesignMethod(value) {
  return AGENT_DESIGN_METHODS.find((definition) => definition.id === value) || AGENT_DESIGN_METHODS[0];
}

export function normalizeAgentDesignMethod(value) {
  return agentDesignMethod(value).id;
}

export function agentDesignMethodPrompt(value, context = {}) {
  const definition = agentDesignMethod(value);
  const sources = definition.researchSources
    .map((source) => `- ${source.label}: ${source.note} (${source.url})`)
    .join('\n');
  const fileEvidence = definition.requiresFileEvidence
    ? JSON.stringify(context?.fileEvidence || { pages: [] }, null, 2)
    : '';
  return [
    `DESIGN METHOD: ${definition.label}`,
    definition.intent,
    'Method principles:',
    ...definition.principles.map((principle) => `- ${principle}`),
    'Method anti-patterns:',
    ...definition.avoid.map((antiPattern) => `- ${antiPattern}`),
    'Research evidence:',
    sources,
    '- Treat references as comparative evidence. Synthesize recurring principles; never reproduce a single shot, brand, asset, or trade dress.',
    definition.requiresFileEvidence ? 'Current-file evidence (authoritative):' : '',
    fileEvidence,
  ].filter(Boolean).join('\n');
}
