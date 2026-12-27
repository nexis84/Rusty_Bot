// Tests for Finder "Send route to EVE client":
// route building (single + split tour), waypoint push chunking, scope re-approval
// redirect + auto-send on return, Finder snapshot restore, top-bar character pill.
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const PI_DIR = path.join(__dirname, '..');
const PUSH_URL = 'https://api.rustybot.co.uk/api/waypoints/push';

function makeCtx() {
    return {
        fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'top', globalAlpha: 1,
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {},
        fill() {}, stroke() {}, save() {}, restore() {}, clearRect() {},
        translate() {}, scale() {}, rotate() {}, setTransform() {}, resetTransform() {}, clip() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: t.length * 5.5 }; },
        fillText() {}
    };
}
const ctx = makeCtx();

const els = {};
function makeEl(name) {
    return {
        name,
        addEventListener() {},
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); },
            toggle(c, force) { if (force === undefined) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); } else if (force) { this._set.add(c); } else { this._set.delete(c); } },
            contains(c) { return this._set.has(c); }
        },
        style: {}, textContent: '', innerHTML: '', value: '',
        dataset: {}, appendChild() {}, insertAdjacentHTML() {},
        querySelectorAll: () => [], querySelector: () => null, closest: () => null,
        getContext: () => ctx
    };
}

const documentStub = {
    readyState: 'loading',
    addEventListener() {},
    getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    body: makeEl('#body'),
    head: { appendChild() {} }
};

function makeStore() {
    const store = {};
    return {
        getItem: k => (k in store ? store[k] : null),
        setItem(k, v) { store[k] = String(v); },
        removeItem(k) { delete store[k]; },
        _raw: store
    };
}
const lsStore = makeStore();
const ssStore = makeStore();

// Mock fetch: captures waypoint pushes; optional queued responses for error tests.
const pushCalls = [];
let pushQueue = [];
// Optional ESI /route/ handler: (from, to, url) => ids array | { status, body }
let routeHandler = null;
const routeCalls = [];
function jsonRes(status, body) {
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
}
const mockFetch = async (url, init) => {
    const u = String(url);
    const rm = u.match(/\/route\/(\d+)\/(\d+)\//);
    if (rm) {
        routeCalls.push({ from: Number(rm[1]), to: Number(rm[2]), url: u, headers: (init && init.headers) || {} });
        if (!routeHandler) return jsonRes(200, []);
        const out = await routeHandler(Number(rm[1]), Number(rm[2]), u);
        if (out && !Array.isArray(out) && typeof out === 'object' && 'status' in out) return jsonRes(out.status, out.body);
        return jsonRes(200, out || []);
    }
    if (u === PUSH_URL) {
        const body = JSON.parse(init.body);
        pushCalls.push({ url: u, method: init.method, headers: init.headers, body });
        if (pushQueue.length) {
            const next = pushQueue.shift();
            return jsonRes(next.status, next.body);
        }
        return jsonRes(200, { ok: true, pushed: body.systems.length });
    }
    return jsonRes(200, []);
};

// JWT-shaped token whose payload carries the granted scopes (decodeJWT reads segment 1).
function makeJwt(scopes) {
    const payload = Buffer.from(JSON.stringify({ scp: scopes }))
        .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'a.' + payload + '.c';
}
const SCOPES_FULL = ['esi-planets.manage_planets.v1', 'esi-location.read_location.v1', 'esi-skills.read_skills.v1', 'esi-ui.write_waypoint.v1'];
const SCOPES_OLD = ['esi-planets.manage_planets.v1', 'esi-location.read_location.v1', 'esi-skills.read_skills.v1'];

const sandbox = {
    console: { log() {}, warn() {}, error(...a) { console.error('[vm]', ...a); } },
    document: documentStub,
    window: {
        addEventListener() {}, PI_ASSET_VERSION: '100',
        location: { hostname: 'localhost', href: '', pathname: '/PI/' },
        history: { replaceState() {} }
    },
    location: { hostname: 'localhost', href: '', pathname: '/PI/' },
    localStorage: lsStore,
    sessionStorage: ssStore,
    navigator: { userAgent: 'test' },
    fetch: mockFetch,
    setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Number, String, Boolean, Object, Array, Set, Map,
    Infinity, isFinite, isNaN, parseFloat, parseInt,
    Uint8Array, URLSearchParams, Promise,
    crypto: require('crypto').webcrypto,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary')
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const files = ['pi-data.js', 'pi-systems.js', 'pi-jumps.js', 'pi-esi-auth.js', 'pi-visualizer.js'];
const code = files.map(f => fs.readFileSync(path.join(PI_DIR, f), 'utf8')).join('\n;\n')
    + '\n;globalThis.__test = { AppState, PI_DATA, PI_JUMPS,' +
      ' get buildCardRoute() { return buildCardRoute; },' +
      ' get finderPathBetween() { return finderPathBetween; },' +
      ' get groupKey() { return groupKey; },' +
      ' get sendFinderRoute() { return sendFinderRoute; },' +
      ' get resumeFinderSession() { return resumeFinderSession; },' +
      ' get pushRouteToClient() { return pushRouteToClient; },' +
      ' get buildSmartAnchors() { return buildSmartAnchors; },' +
      ' get updateSsoUI() { return updateSsoUI; },' +
      ' get clearFinderSnapshot() { return clearFinderSnapshot; },' +
      ' get loadPendingRouteSend() { return loadPendingRouteSend; },' +
      ' get runFindBestSystems() { return runFindBestSystems; } };';
vm.runInContext(code, sandbox, { filename: 'combined-pi.js' });
const T = sandbox.__test;
const A = vm.runInContext('piEsiAuth', sandbox);
const PI_JUMPS = vm.runInContext('PI_JUMPS', sandbox);

function setToken(scopes) {
    A.tokens['1'] = {
        characterId: '1', characterName: 'Test Pilot',
        accessToken: makeJwt(scopes), refreshToken: 'r', expiresAt: Date.now() + 3600000
    };
    A.setCurrentCharacter('1');
}

let totalFail = 0;
function check(cond, label, detail) {
    if (cond) { console.log('PASS ' + label); return; }
    totalFail++;
    console.error('FAIL ' + label + (detail ? ' — ' + detail : ''));
}

(async () => {
    T.AppState.systemsLoaded = true;
    T.AppState.jumpsLoaded = true;
    setToken(SCOPES_FULL);

    const jitaId = 30000142;
    const dodixieId = 30002659;
    T.AppState.finder.originSystemId = jitaId;
    T.AppState.finder.originSource = 'manual';
    els.finderJumps.value = '10';
    els.finderMaxSystems.value = '1';
    els.regionSelect.value = '10000002';

    // Single-system plans: Rocket Fuel around Jita.
    let rocketFuelId = null;
    for (const m of Object.values(T.PI_DATA.materials)) {
        if (m.name === 'Rocket Fuel') { rocketFuelId = m.id; break; }
    }
    els.finderProduct.value = String(rocketFuelId);
    await T.runFindBestSystems();
    const singleRows = T.AppState.finder.spotRows || [];
    const single = singleRows.find(g => g.systems.length === 1) || null;
    check(!!single, 'found a single-system plan near Jita');

    // Split plans only appear when no single system in radius can build the
    // product: Broadcast Node (2867) within 2 jumps of Dodixie.
    T.AppState.finder.originSystemId = dodixieId;
    els.finderJumps.value = '2';
    els.finderMaxSystems.value = '3';
    els.finderProduct.value = '2867';
    await T.runFindBestSystems();
    const splitRows = T.AppState.finder.spotRows || [];
    const split = splitRows.find(g => g.systems.length > 1) || null;
    check(!!split, 'found a split plan within 2 jumps of Dodixie');

    // ---- Route building ----
    if (single) {
        const route = T.buildCardRoute(single);
        const shown = single.systems[0].route;
        check(route.length === shown.length && route.every((id, i) => id === shown[i]),
            'single card route equals the shown gate route', JSON.stringify(route) + ' vs ' + JSON.stringify(shown));
        check(route[0] === jitaId && route[route.length - 1] === single.systems[0].sys.id,
            'single card route runs origin -> system');
    }
    if (split) {
        const route = T.buildCardRoute(split);
        const stops = split.systems.map(s => s.sys.id);
        check(route[0] === dodixieId, 'split card route starts at origin', String(route[0]));
        let cursor = 0;
        let allVisitedInOrder = true;
        for (const stop of stops) {
            const idx = route.indexOf(stop, cursor);
            if (idx === -1) { allVisitedInOrder = false; break; }
            cursor = idx;
        }
        check(allVisitedInOrder, 'split card route visits every plan system in order', JSON.stringify(route));
        let adjacent = true;
        for (let i = 1; i < route.length; i++) {
            const a = route[i - 1], b = route[i];
            const ok = (PI_JUMPS[a] || []).includes(b) || (PI_JUMPS[b] || []).includes(a);
            if (!ok || a === b) { adjacent = false; console.error('  bad hop ' + a + ' -> ' + b); break; }
        }
        check(adjacent, 'split card route hops are gate-connected with no duplicates');
    }

    // ---- Push via sendFinderRoute (single card) ----
    const targetGroup = single || split;
    const targetKey = T.groupKey(targetGroup);
    const targetRoute = T.buildCardRoute(targetGroup);
    const before = pushCalls.length;
    T.AppState.viewMode = 'finder';
    const ok = await T.sendFinderRoute(targetRoute, { key: targetKey, label: 'Test' });
    check(ok === true, 'sendFinderRoute resolves true on success', els.finderRouteStatus.textContent);
    check(pushCalls.length === before + 1, 'one push request for a short route');
    const call = pushCalls[pushCalls.length - 1];
    check(call.method === 'POST', 'push uses POST');
    check(!!call.headers && call.headers['Content-Type'] === 'application/json', 'push sends JSON content type');
    check(call.body.access_token === A.tokens['1'].accessToken, 'push carries the PI access token');
    check(call.body.character_id === '1', 'push carries the character id');
    check(call.body.clear_first === true, 'first chunk clears existing waypoints');
    check(Array.isArray(call.body.systems) && call.body.systems.length === targetRoute.length
        && call.body.systems.every((id, i) => id === targetRoute[i]), 'push systems equal the card route');
    check(els.finderRouteStatus.textContent.includes('Route sent to Test Pilot'),
        'status confirms route sent to the character', els.finderRouteStatus.textContent);
    check(els.finderRouteStatus.classList.contains('ok') && !els.finderRouteStatus.classList.contains('hidden'),
        'status styled as success and visible');

    // ---- Smart anchors (same algorithm as Rusty Routes) ----
    const o = 30000142, a = 30000144, b = 30000145, d = 30000146;
    routeCalls.length = 0;
    routeHandler = (from, to) => {
        if (from === o && to === d) return [o, 99999999, d]; // client route deviates from the plan
        if (from === a && to === d) return [a, b, d];        // required leg matches the planned tail
        return [];
    };
    const anchorsDev = await T.buildSmartAnchors([o, a, b, d], 'shortest');
    check(Array.isArray(anchorsDev) && anchorsDev.length === 3 && anchorsDev[0] === o && anchorsDev[1] === a && anchorsDev[2] === d,
        'smart anchors keep an intermediate anchor where the client route deviates', JSON.stringify(anchorsDev));
    check(routeCalls.length >= 1
        && routeCalls[0].url === 'https://esi.evetech.net/latest/route/30000142/30000146/?flag=shortest&datasource=tranquility',
        'uses the ESI /route/ endpoint with flag=shortest (like Rusty Routes)', routeCalls[0] && routeCalls[0].url);
    routeHandler = (from, to) => (from === o && to === d) ? [o, a, b, d] : [];
    const anchorsMatch = await T.buildSmartAnchors([o, a, b, d], 'shortest');
    check(Array.isArray(anchorsMatch) && anchorsMatch.length === 2 && anchorsMatch[0] === o && anchorsMatch[1] === d,
        'smart anchors collapse to origin + destination when client routing matches', JSON.stringify(anchorsMatch));
    const anchorsShort = await T.buildSmartAnchors([o, a], 'shortest');
    check(anchorsShort === null, 'two-system plan falls back to the full chain (same as Rusty Routes)');
    routeHandler = () => ({ status: 500, body: { error: 'boom' } });
    const anchorsErr = await T.buildSmartAnchors([o, a, b, d], 'shortest');
    check(anchorsErr === null, 'ESI route failure falls back to the full chain');
    routeHandler = null;

    // ---- Smart push integration: only the anchors reach the EVE client ----
    const longGroup = singleRows.find(g => g.systems.length === 1 && g.systems[0].route.length >= 4);
    check(!!longGroup, 'found a multi-jump single plan for smart push');
    if (longGroup) {
        const longGroupRoute = T.buildCardRoute(longGroup);
        routeHandler = (from, to) => (from === longGroupRoute[0] && to === longGroupRoute[longGroupRoute.length - 1])
            ? longGroupRoute.slice() : [];
        pushCalls.length = 0;
        const okSmart = await T.sendFinderRoute(longGroupRoute, { key: T.groupKey(longGroup), label: 'Smart' });
        check(okSmart === true, 'smart send succeeds');
        const smartCall = pushCalls[pushCalls.length - 1];
        check(pushCalls.length === 1 && !!smartCall && smartCall.body.systems.length === 2
            && smartCall.body.systems[0] === longGroupRoute[0]
            && smartCall.body.systems[1] === longGroupRoute[longGroupRoute.length - 1],
            'smart push sends only origin + destination instead of every hop',
            smartCall ? JSON.stringify(smartCall.body.systems) + ' planned=' + longGroupRoute.length : 'no push');
        if (smartCall) check(smartCall.body.clear_first === true, 'smart push clears existing waypoints');
        check(els.finderRouteStatus.textContent.includes('(2 waypoints)'), 'status reports the anchor waypoint count', els.finderRouteStatus.textContent);
        routeHandler = null;
    }

    // ---- Chunking: 51 waypoints -> 50 + 1 ----
    pushCalls.length = 0;
    const longRoute = Array.from({ length: 51 }, (_, i) => 30000001 + i);
    const pushed = await T.pushRouteToClient(longRoute);
    check(pushed === 51, 'pushRouteToClient totals pushed waypoints across chunks', String(pushed));
    check(pushCalls.length === 2, 'long route split into 2 requests', String(pushCalls.length));
    if (pushCalls.length === 2) {
        check(pushCalls[0].body.systems.length === 50 && pushCalls[0].body.clear_first === true, 'first chunk: 50 systems, clear_first');
        check(pushCalls[1].body.systems.length === 1 && pushCalls[1].body.clear_first === false, 'second chunk: 1 system, no clear');
        check(pushCalls[0].body.systems[0] === longRoute[0] && pushCalls[1].body.systems[0] === longRoute[50], 'chunks keep route order');
    }

    // ---- Error path ----
    pushCalls.length = 0;
    pushQueue.push({ status: 502, body: { error: 'ESI 500 on system 30000142: boom', failedAt: 0, pushed: 0 } });
    const okErr = await T.sendFinderRoute(targetRoute, { key: targetKey });
    check(okErr === false, 'sendFinderRoute resolves false on push failure');
    check(els.finderRouteStatus.textContent.includes('Send failed') && els.finderRouteStatus.classList.contains('error'),
        'status shows send failure', els.finderRouteStatus.textContent);

    // ---- Top-bar character pill ----
    T.updateSsoUI();
    check(els.topSsoCharacterName.textContent === 'Test Pilot', 'top-bar shows signed-in character name', els.topSsoCharacterName.textContent);
    check(!els.topSsoCharacter.classList.contains('hidden'), 'top-bar character pill visible when signed in');

    // ---- Missing waypoint scope -> re-approval redirect + pending send ----
    els.finderProduct.value = '2867';
    await T.runFindBestSystems();
    setToken(SCOPES_OLD);
    let loginCalls = 0;
    A.initiateLogin = async () => { loginCalls++; };
    const pendingGroup = T.AppState.finder.spotRows.find(g => g.systems.length > 1) || T.AppState.finder.spotRows[0];
    const pendingKey = T.groupKey(pendingGroup);
    const pendingRoute = T.buildCardRoute(pendingGroup);
    pushCalls.length = 0;
    const okOld = await T.sendFinderRoute(pendingRoute, { key: pendingKey, label: 'Pending card' });
    check(okOld === false, 'old login without waypoint scope does not push');
    check(loginCalls === 1, 'old login triggers EVE SSO re-approval');
    check(pushCalls.length === 0, 'nothing pushed before re-approval');
    const savedPending = T.loadPendingRouteSend();
    check(!!savedPending && savedPending.key === pendingKey && savedPending.route.length === pendingRoute.length,
        'pending route saved for after login');
    check(!!ssStore.getItem('pi_finder_snapshot'), 'Finder snapshot saved before redirect');
    check(els.finderRouteStatus.textContent.includes('Redirecting to EVE SSO'), 'status explains the SSO redirect', els.finderRouteStatus.textContent);

    // ---- Simulated return from SSO: fresh in-memory state, new token scope ----
    const f = T.AppState.finder;
    f.originSystemId = null; f.originSource = null; f._bfs = null; f.spotRows = [];
    f.activePanel = null; f.spotProductName = ''; f.scanResults = []; f.bestProductId = null;
    f.bestStats = null; f.localRegionName = ''; f.expandedSpot = null;
    els.finderProduct.value = '';
    T.AppState.viewMode = 'finder';
    setToken(SCOPES_FULL);
    pushCalls.length = 0;
    await T.resumeFinderSession();
    check(f.spotRows.length > 0, 'Finder results restored from snapshot after SSO return', String(f.spotRows.length));
    check(f.originSystemId === dodixieId, 'Finder origin restored', String(f.originSystemId));
    check(pushCalls.length >= 1, 'pending route auto-sent after login', String(pushCalls.length));
    if (pushCalls.length) {
        const auto = pushCalls[0].body;
        check(auto.clear_first === true && auto.systems.length === pendingRoute.length
            && auto.systems.every((id, i) => id === pendingRoute[i]), 'auto-send pushes the pending route');
    }
    check(T.loadPendingRouteSend() === null, 'pending send cleared after auto-send');
    check(els.finderRouteStatus.textContent.includes('Route sent to Test Pilot') && els.finderRouteStatus.classList.contains('ok'),
        'status confirms auto-sent route', els.finderRouteStatus.textContent);

    // ---- Sign out hides the character pill ----
    A.logout();
    T.updateSsoUI();
    check(els.topSsoCharacter.classList.contains('hidden'), 'top-bar character pill hidden when signed out');

    console.log(totalFail === 0 ? '\nALL PASS' : `\n${totalFail} FAILURE(S)`);
    process.exit(totalFail === 0 ? 0 : 1);
})().catch(e => { console.error('[route-send] EXCEPTION:', e); process.exit(1); });
