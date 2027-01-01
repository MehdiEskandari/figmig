import type { PaintEditorEngine, PaintEditorOperation, PaintEditorTarget, PaintDefinitionEngine, PaintDefinitionResult, PaintEditorNavigation } from './engine-types';

type Collection = PaintEditorTarget['collection'];
export type PaintEditorEntrance = Readonly<{
  collection: Collection; sourceIndex: number; entrance: NonNullable<PaintEditorTarget['entrance']>;
  key?: string;
}>;
type Registration = { engine: PaintEditorEngine };
type Route = { token: string; nativeToken: string; collection: Collection; entrance: PaintEditorEntrance; registration: Registration };
type DefinitionRoute = { token: string; nativeToken: string; collection: Collection; registration: Registration; namespace: PaintDefinitionEngine };
type Session = { route: Route; nativeToken: string };
type NavigationRoute = { token: string; nativeToken: string; route: Route; namespace: PaintEditorNavigation };
let sequence = 0;

/** One stable engine for the shared UI store. Registrations never reconnect the
 * store or replace another collection's active capture. Native editor/session
 * tokens stay private and are namespaced, including engines that use identical
 * token strings. Call the active store's cancel terminal BEFORE replacing an
 * active registration; only that owner can authorize rollback while still live.
 */
export function createPaintEditorEngineRouter() {
  const registrations = new Map<Collection, Registration>();
  const routes = new Map<string, Route>();
  const sessions = new Map<string, Session>();
  const definitions = new Map<string, DefinitionRoute>();
  const navigations = new Map<string, NavigationRoute>();
  type DraftRouter = {engine:PaintEditorEngine;register(collections:readonly Collection[],engine:PaintEditorEngine):void;unregister(collections:readonly Collection[]):void;ownsNativeToken(token:string,nativeToken:string):boolean};
  let customRouter: DraftRouter | null = null;
  let customDefinition: DefinitionRoute | null = null;
  const draftRouter = (): DraftRouter => customRouter ||= createPaintEditorEngineRouter();
  function retireCustom(route: DefinitionRoute) { if (customDefinition === route) { customDefinition = null;customRouter?.unregister(['styleVariableDraft']); } }
  const registered = (route: Route) => routes.get(route.token) === route && registrations.get(route.collection) === route.registration;
  const current = (route: Route) => registered(route) && route.registration.engine.isCurrent(route.nativeToken) && registered(route);
  const live = (token: string) => { const route = routes.get(token);return route && current(route) ? route : null; };
  function operation(route: Route, supplied: PaintEditorOperation): PaintEditorOperation {
    return Object.freeze({ editorToken: route.nativeToken, signal: supplied.signal, ...(supplied.anchor ? { anchor: supplied.anchor } : {}),
      isCurrent: () => supplied.editorToken === route.token && !supplied.signal.aborted && current(route) && supplied.isCurrent() && current(route) });
  }
  const definitionRegistered = (route: DefinitionRoute) => definitions.get(route.token) === route
    && registrations.get(route.collection) === route.registration && route.registration.engine.definition === route.namespace;
  const definitionLive = (token: string) => {
    const route = definitions.get(token);
    return route && definitionRegistered(route) && route.namespace.isCurrent(route.nativeToken) && definitionRegistered(route) ? route : null;
  };
  function definitionResult(route: DefinitionRoute, result: PaintDefinitionResult): PaintDefinitionResult {
    if (!definitionRegistered(route)) return { accepted: false };
    if (result.closed && result.accepted) { definitions.delete(route.token);retireCustom(route);return result; }
    return definitionLive(route.token) ? result : { accepted: false };
  }
  const definition: PaintDefinitionEngine = Object.freeze<PaintDefinitionEngine>({
    get custom() { return draftRouter().engine; },
    captureCustom(token) {
      const route=definitionLive(token);if(!route?.namespace.captureCustom||!route.namespace.custom)return null;
      const custom=route.namespace.custom,ticket=route.namespace.captureCustom(route.nativeToken);
      if(!ticket||definitionLive(token)!==route||route.namespace.custom!==custom)return null;
      const currentDefinition=()=>definitionLive(route.token)===route&&route.namespace.custom===custom;
      draftRouter().register(['styleVariableDraft'],{...custom,isCurrent(nativeToken){return currentDefinition()&&custom.isCurrent(nativeToken)&&currentDefinition();}});
      customDefinition=route;return ticket;
    },
    isCurrent: token => !!definitionLive(token),
    read(token) { const route = definitionLive(token);if (!route) return null;
      const result = route.namespace.read(route.nativeToken);return definitionLive(token) === route ? result : null; },
    input(token, control, value, options) { const route = definitionLive(token);return route
      ? definitionResult(route, route.namespace.input(route.nativeToken, control, value, options)) : { accepted: false }; },
    fieldKey(token, control, event) { const route = definitionLive(token);return route
      ? definitionResult(route, route.namespace.fieldKey(route.nativeToken, control, event)) : { accepted: false }; },
    command(token, command) { const route = definitionLive(token);return route
      ? definitionResult(route, route.namespace.command(route.nativeToken, command)) : { accepted: false }; },
    close(token, reason) { const route = definitions.get(token);if (!route) return false;
      definitions.delete(token);retireCustom(route);return route.namespace.close(route.nativeToken, reason); },
  });
  function retireDefinitions() {
    for (const route of [...definitions.values()]) if (!definitionRegistered(route)) {
      definitions.delete(route.token);retireCustom(route);route.namespace.close(route.nativeToken, 'retire');
    }
  }
  const navigationRegistered = (held: NavigationRoute) => navigations.get(held.token) === held
    && registered(held.route) && held.route.registration.engine.navigation === held.namespace;
  function navigationLive(token: string) {
    const held = navigations.get(token);
    return held && navigationRegistered(held) && held.namespace.isCurrent(held.nativeToken) && navigationRegistered(held) ? held : null;
  }
  const navigation: PaintEditorNavigation = Object.freeze<PaintEditorNavigation>({
    isCurrent: token => !!navigationLive(token),
    open(token, anchor) {
      const held = navigationLive(token);if (!held) return false;
      // Consume before entering a destination. Its intentional parent retirement
      // cannot close the new destination through this pending-ticket registry.
      navigations.delete(token);
      let opened = false;
      try { opened = held.namespace.open(held.nativeToken, anchor) === true;return opened; }
      finally { if (!opened) held.namespace.close(held.nativeToken); }
    },
    close(token) {
      const held = navigations.get(token);if (!held) return;
      navigations.delete(token);held.namespace.close(held.nativeToken);
    },
  });
  function retireNavigations() {
    for (const held of [...navigations.values()]) if (!navigationRegistered(held)) navigation.close(held.token);
  }
  const engine: PaintEditorEngine = Object.freeze<PaintEditorEngine>({
    definition, navigation,
    open(target) {
      const registration = registrations.get(target.collection);if (!registration) return null;
      const nativeToken = registration.engine.open(target);if (!nativeToken) return null;
      if (registrations.get(target.collection) !== registration) { registration.engine.close(nativeToken, 'retire');return null; }
      const entrance = Object.freeze({ collection: target.collection, sourceIndex: target.index, entrance: target.entrance || 'paint',
        ...(target.collection === 'selectionColors' && typeof target.key === 'string' ? { key: target.key } : {}) });
      const route: Route = { token: `paint-route:${++sequence}`, nativeToken, collection: target.collection, entrance, registration };
      routes.set(route.token, route);return route.token;
    },
    initialUi(token) { const route = live(token);return route?.registration.engine.initialUi?.(route.nativeToken) || {}; },
    isCurrent: token => !!live(token),
    read(token, ui) { const route = live(token);return route?.registration.engine.read(route.nativeToken, ui) || null; },
    readNested(token, ui, stop) { const route = live(token);return route?.registration.engine.readNested?.(route.nativeToken, ui, stop) || null; },
    close(token, reason) {
      const route = routes.get(token);if (!route) return;
      routes.delete(token);for (const [key, session] of sessions) if (session.route === route) sessions.delete(key);
      retireNavigations();
      route.registration.engine.close(route.nativeToken, reason);
    },
    begin(token, control, kind, supplied) {
      const route = live(token);if (!route) return null;
      const op = operation(route, supplied);if (!op.isCurrent()) return null;
      const started = route.registration.engine.begin(route.nativeToken, control, kind, op);if (!started) return null;
      if (!op.isCurrent()) { route.registration.engine.finish(route.nativeToken, started.token, 'cancel', op);return null; }
      const sessionToken = `paint-route-session:${++sequence}`;
      sessions.set(sessionToken, { route, nativeToken: started.token });return { token: sessionToken, value: started.value };
    },
    preview(token, interactionToken, value, supplied) {
      const route = live(token), session = sessions.get(interactionToken);
      if (!route || session?.route !== route) return { valid: false, accepted: false };
      const op = operation(route, supplied);return op.isCurrent()
        ? route.registration.engine.preview(route.nativeToken, session.nativeToken, value, op) : { valid: false, accepted: false };
    },
    finish(token, interactionToken, reason, supplied) {
      const route = routes.get(token), session = sessions.get(interactionToken);
      if (!route || session?.route !== route) return { status: 'released', accepted: false };
      sessions.delete(interactionToken);
      // Retired captures still receive a release-only terminal; their translated
      // operation is false and cannot borrow a newer engine's mutation authority.
      return route.registration.engine.finish(route.nativeToken, session.nativeToken, reason, operation(route, supplied));
    },
    execute(token, command, supplied) {
      const route = live(token);if (!route) return false;
      const op = operation(route, supplied);if (!op.isCurrent()) return false;
      const navigationNamespace = route.registration.engine.navigation;
      const result = route.registration.engine.execute(route.nativeToken, command, op);
      if (result && typeof result === 'object' && result.navigationToken) {
        const nativeToken = result.navigationToken;
        let delivered = false;
        try {
          if (!['open-definition', 'edit-definition'].includes(command.kind) || !result.accepted || result.definitionToken
            || !navigationNamespace || !op.isCurrent() || route.registration.engine.navigation !== navigationNamespace
            || !navigationNamespace.isCurrent(nativeToken) || !op.isCurrent() || route.registration.engine.navigation !== navigationNamespace) return false;
          const held: NavigationRoute = { token: `paint-navigation-route:${++sequence}`, nativeToken, route, namespace: navigationNamespace };
          navigations.set(held.token, held);delivered = true;return { ...result, navigationToken: held.token };
        } finally {
          if (!delivered) navigationNamespace?.close(nativeToken);
        }
      }
      if (!result || typeof result !== 'object' || !result.definitionToken) return result;
      const namespace = route.registration.engine.definition, nativeToken = result.definitionToken;
      if (command.kind !== 'create-definition' || !result.accepted || !namespace
        || registrations.get(route.collection) !== route.registration || supplied.signal.aborted
        || !namespace.isCurrent(nativeToken) || registrations.get(route.collection) !== route.registration
        || route.registration.engine.definition !== namespace) {
        namespace?.close(nativeToken, 'retire');return false;
      }
      const definitionRoute: DefinitionRoute = { token: `paint-definition-route:${++sequence}`, nativeToken,
        collection: route.collection, registration: route.registration, namespace };
      definitions.set(definitionRoute.token, definitionRoute);
      return { ...result, definitionToken: definitionRoute.token };
    },
    async request(token, request, supplied) {
      const route = live(token);if (!route) return false;
      const op = operation(route, supplied);if (!op.isCurrent()) return false;
      const accepted = await route.registration.engine.request(route.nativeToken, request, op);
      return accepted === true && op.isCurrent();
    },
  });
  return Object.freeze({ engine,
    collection: (token: string | null) => token ? routes.get(token)?.collection || null : null,
    // Detached scalar presentation only. The single-use capture and native
    // source/session tokens never escape the private router.
    readEntrance: (token: string) => live(token)?.entrance || null,
    ownsNativeToken: (token:string,nativeToken:string) => typeof nativeToken==='string'&&!!nativeToken&&live(token)?.nativeToken===nativeToken,
    ownsDefinitionCustomToken: (token:string|null,nativeToken:string) => !!token&&!!customDefinition&&definitionLive(customDefinition.token)===customDefinition&&customRouter?.ownsNativeToken(token,nativeToken)===true,
    hasRegistrations: () => registrations.size > 0,
    registered: (collection: Collection) => registrations.has(collection),
    registration: (collection: Collection) => registrations.get(collection)?.engine || null,
    register(collections: readonly Collection[], next: PaintEditorEngine) {
      for (const collection of collections) if (registrations.get(collection)?.engine !== next) registrations.set(collection, { engine: next });
      retireDefinitions();
      retireNavigations();
    },
    unregister(collections: readonly Collection[]) { for (const collection of collections) registrations.delete(collection);retireDefinitions();retireNavigations(); },
  });
}
