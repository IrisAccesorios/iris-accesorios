const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const jwt = (seconds) => `header.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + seconds })).toString('base64url')}.signature`;
function setup(initial, fetch) {
  const jar = new Map(Object.entries(initial));
  const store = { get: (key) => jar.has(key) ? { value: jar.get(key) } : undefined, set: (key, value) => jar.set(key, value), delete: (key) => jar.delete(key) };
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync('src/lib/session.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const jsonExports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/http/read-json.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: jsonExports });
  const requireDependency = (specifier) => {
    if (specifier === 'next/headers') return { cookies: async () => store };
    if (specifier === '@/lib/http/read-json') return jsonExports;
    throw new Error(`Unexpected dependency: ${specifier}`);
  };
  vm.runInNewContext(source, { exports, require: requireDependency, Buffer, Date, Map, JSON, fetch, AbortController, setTimeout, clearTimeout, process: { env: { BACKEND_API_URL: 'http://backend.test' } } });
  return { session: exports, jar };
}

test('valid access token does not refresh', async () => {
  const token = jwt(600);
  const { session } = setup({ erp_session: token }, () => assert.fail('unexpected fetch'));
  assert.equal(await session.getAuthToken(), token);
});
for (const expired of [false, true]) {
  test(expired ? 'expired JWT refreshes' : 'missing access cookie refreshes', async () => {
    const token = jwt(900);
    const { session, jar } = setup({ erp_refresh_session: 'old-refresh', ...(expired ? { erp_session: jwt(-1) } : {}) }, async () => Response.json({ accessToken: token, refreshToken: 'new-refresh' }));
    assert.equal(await session.getAuthToken(), token);
    assert.equal(jar.get('erp_refresh_session'), 'new-refresh');
  });
}
test('concurrent requests share one rotation', async () => {
  let calls = 0;
  const token = jwt(900);
  const { session } = setup({ erp_refresh_session: 'old-refresh' }, async () => { calls++; return Response.json({ access_token: token, refresh_token: 'new-refresh' }); });
  const result = await Promise.all([session.getAuthToken(), session.getAuthToken()]);
  assert.deepEqual(result, [token, token]);
  assert.equal(calls, 1);
});
test('rejected refresh clears session', async () => {
  const { session, jar } = setup({ erp_refresh_session: 'invalid' }, async () => new Response(null, { status: 401 }));
  assert.equal(await session.getAuthToken(), null);
  assert.equal(jar.has('erp_refresh_session'), false);
});
test('temporary backend failure preserves refresh cookie', async () => {
  const { session, jar } = setup({ erp_refresh_session: 'valid' }, async () => new Response(null, { status: 503 }));
  await assert.rejects(session.getAuthToken(), /renovar/);
  assert.equal(jar.get('erp_refresh_session'), 'valid');
});
test('server component read does not rotate cookies', async () => {
  const { session } = setup({ erp_refresh_session: 'valid' }, () => assert.fail('unexpected fetch'));
  assert.equal(await session.getAuthSession(), null);
});

test('Dashboard scope comes from the verified Backend profile and exposes no branch identifiers', async () => {
  const branchId = '66666666-6666-4666-8666-666666666666';
  const cases = [
    [{ rol: 'ADMIN' }, true],
    [{ roles: ['SUPERADMIN'] }, true],
    [{ branchId }, true],
    [{ assignedBranchId: branchId }, true],
    [{ branch_id: branchId }, true],
    [{ branchIds: [branchId] }, true],
    [{}, false],
    [{ branchIds: [] }, false],
    [{ branchId: 'invalid', branchIds: [branchId] }, false],
    [{ hasDashboardScope: true, permissions: ['dashboard:read', 'branches:read'] }, false],
  ];

  for (const [fields, expected] of cases) {
    const user = { id: 'fixture', email: 'session@example.test', rol: 'EMPLEADO', permissions: ['dashboard:read'], ...fields };
    const { session } = setup({ erp_session: jwt(600) }, async (url) => {
      assert.equal(url, 'http://backend.test/users/profile');
      return Response.json({ success: true, data: { user } });
    });
    const currentSession = await session.getAuthSession();
    assert.equal(currentSession.user.hasDashboardScope, expected, JSON.stringify(fields));
    for (const key of ['branchId', 'assignedBranchId', 'branch_id', 'branchIds']) {
      assert.equal(Object.hasOwn(currentSession.user, key), false, key);
    }
  }
});
