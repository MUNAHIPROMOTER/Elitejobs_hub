// Burn is one table only: login/signup positions are rows, the first login
// position's rooms are deduplicated columns, and every cell has a switch.
// Invalid position/room cells have disabled, blurred switches, never actions.
const fs = require('fs'), vm = require('vm'), assert = require('assert'), path = require('path');
const rootPath = path.join(__dirname, '..', 'index.html');
const bundledPath = path.join(__dirname, '..', 'server', 'public', 'index.html');
const html = fs.readFileSync(rootPath, 'utf8');
assert.equal(fs.readFileSync(bundledPath, 'utf8'), html, 'root and bundled Hub screens stay synchronized');

function matrixHarness() {
  const context = { console };
  vm.createContext(context);
  const roleStart = html.indexOf('const P=');
  const roleEnd = html.indexOf('const ago=', roleStart);
  assert.ok(roleStart >= 0 && roleEnd > roleStart, 'navigation definitions are present');
  vm.runInContext(html.slice(roleStart, roleEnd), context);

  const posStart = html.indexOf('const POS=');
  const posEnd = html.indexOf(',DEPT=', posStart);
  assert.ok(posStart >= 0 && posEnd > posStart, 'login/signup position mapping is present');
  vm.runInContext(html.slice(posStart, posEnd) + ';', context);

  vm.runInContext('globalThis.S={staff:[],burns:{}};', context);
  const escStart = html.indexOf('const esc=');
  const escEnd = html.indexOf('\n', escStart);
  assert.ok(escStart >= 0 && escEnd > escStart, 'HTML escaping helper is present');
  vm.runInContext(html.slice(escStart, escEnd), context);
  vm.runInContext('globalThis.itKey=()=> "test-it-key"; globalThis.V={itgate:()=> "IT GATE"};', context);

  const helperStart = html.indexOf('function burnLabels(k)');
  const helperEnd = html.indexOf('const V={', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'matrix data helpers are present');
  vm.runInContext(html.slice(helperStart, helperEnd), context);

  const burnStart = html.indexOf(' burn(){');
  const burnBodyStart = html.indexOf('{', burnStart) + 1;
  const burnEnd = html.indexOf('\n },\npush(){', burnStart);
  assert.ok(burnStart >= 0 && burnEnd > burnBodyStart, 'Burn renderer is present');
  vm.runInContext('globalThis.renderBurn=function(){' + html.slice(burnBodyStart, burnEnd) + '};', context);

  return {
    context,
    data: () => vm.runInContext('burnMatrixData()', context),
    render: () => vm.runInContext('renderBurn()', context),
    run: code => vm.runInContext(code, context)
  };
}

const h = matrixHarness();
const expectedPositions = [...new Set(Array.from(h.run('Object.keys(POS).map(label=>String(POS[label]||""))')).filter(Boolean))];
const base = h.data();
assert.deepEqual(Array.from(base.positions), expectedPositions, 'rows are exactly the login/signup positions in login order');
assert.ok(base.positions.length > 0, 'login positions are present');

const first = base.positions[0];
const expectedRooms = Array.from(h.run(`(()=>{const d=Object.prototype.hasOwnProperty.call(R,${JSON.stringify(first)})?R[${JSON.stringify(first)}]:null;const out=[],seen=new Set();((d&&d.nav)||[]).forEach(group=>((group[1]||[]).forEach(x=>{const label=String(x&&x.l||'');if(label&&!seen.has(label)){seen.add(label);out.push(label)}})));return out})()`));
assert.deepEqual(Array.from(base.rooms), expectedRooms, 'columns are the first login position rooms only');
assert.equal(new Set(base.rooms).size, base.rooms.length, 'no room is doubled in a column');
assert.ok(base.rooms.length > 0, 'room columns are present');

const output = h.render();
assert.equal((output.match(/<table>/g) || []).length, 1, 'exactly one table');
assert.equal((output.match(/<tbody>/g) || []).length, 1, 'one table body');
assert.equal((output.match(/<tr>/g) || []).length, base.positions.length + 1, 'one header and one row per login position');
assert.equal((output.match(/role="switch"/g) || []).length, base.positions.length * base.rooms.length, 'every position/room cell has a switch');
assert.ok(!output.includes('burn-head') && !output.includes('burn-legend') && !output.includes('burn-panel'), 'no extra cards or legend around the table');
assert.ok(output.includes('data-a="burn|admin|Dashboard"'), 'an assigned position/room switch remains active');
assert.ok(!output.includes('data-a="burn|it|'), 'IT Support remains protected');
assert.ok(output.includes('burn-protected'), 'protected IT switches are identified');

const invalidRoom = base.rooms.find(room => !base.assigned.get('hr').has(room));
assert.ok(invalidRoom, 'there is an invalid HR position/room cell to test');
const hrRow = output.split('<tr>').find(part => part.includes('HR Manager')) || '';
const escapedInvalidRoom = h.run(`esc(${JSON.stringify(invalidRoom)})`);
assert.ok(hrRow.includes(`aria-label="Not assigned ${escapedInvalidRoom} on HR Manager"`), 'invalid cell names the unavailable room');
assert.ok(hrRow.includes('burn-na'), 'invalid cell uses the blur style');
assert.ok(hrRow.includes('disabled aria-disabled="true"'), 'invalid switch is disabled');
assert.ok(!hrRow.includes(`data-a="burn|hr|${invalidRoom}"`), 'invalid switch has no Burn action');

// Staff-only and old burn-only entries must not add rows or columns.
h.run(`S.staff.push({role:'Custom Role'}); S.burns={admin:['Retired room'],custom:['Old room']};`);
const extended = h.data();
assert.deepEqual(Array.from(extended.positions), expectedPositions, 'staff-only roles are not added to the login table');
assert.deepEqual(Array.from(extended.rooms), expectedRooms, 'old burn keys do not add room columns');
const extendedOutput = h.render();
assert.ok(!extendedOutput.includes('Custom Role') && !extendedOutput.includes('Retired room'), 'only the requested source data is rendered');

// A real valid burn still renders as an active Restore switch.
h.run(`S.burns={admin:['Dashboard']};`);
const liveOutput = h.render();
assert.ok(liveOutput.includes('data-a="burn|admin|Dashboard"'), 'the valid burn keeps its switch action');
assert.ok(liveOutput.includes('aria-label="Restore Dashboard on Admin"'), 'a burned valid cell can be restored');
h.run(`S.burns={}; itKey=()=> '';`);
assert.equal(h.render(), 'IT GATE', 'the existing IT-key gate is retained');

console.log('ALL PASS (login-position rows, deduplicated first-position room columns, and blurred disabled invalid switches)');
