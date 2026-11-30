import assert from 'node:assert/strict';
import { canHaveBot, isProtectedAccount, roleChangeError } from '../roles.js';

const admin = { id: 1, email: 'boss@example.com', role: 'superadmin', disabled: 0 };
const other = { id: 2, email: 'second@example.com', role: 'superadmin', disabled: 0 };
const user = { id: 3, email: 'user@example.com', role: 'user', disabled: 0 };
const envAdminEmail = 'Boss@Example.com';

const cases = {
  'a normal user gets a bot': () => assert.equal(canHaveBot(user), true),
  'a super admin never gets a bot': () => assert.equal(canHaveBot(admin), false),
  'a disabled user gets no bot': () => assert.equal(canHaveBot({ ...user, disabled: 1 }), false),
  'a missing account gets no bot': () => assert.equal(canHaveBot(undefined), false),
  'the .env super admin is protected': () => assert.equal(isProtectedAccount(admin, envAdminEmail), true),
  'nothing is protected without an .env email': () => assert.equal(isProtectedAccount(admin, ''), false),
  'a super admin can promote a user': () =>
    assert.equal(roleChangeError({ actor: admin, target: user, role: 'superadmin', envAdminEmail }), null),
  'a super admin can demote another one': () =>
    assert.equal(roleChangeError({ actor: admin, target: other, role: 'user', envAdminEmail }), null),
  'nobody changes their own role': () =>
    assert.match(roleChangeError({ actor: other, target: other, role: 'user', envAdminEmail }), /own role/),
  'the .env super admin cannot be demoted': () =>
    assert.match(roleChangeError({ actor: other, target: admin, role: 'user', envAdminEmail }), /\.env/),
  'unknown roles are rejected': () =>
    assert.match(roleChangeError({ actor: admin, target: user, role: 'owner', envAdminEmail }), /Role must be/)
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
  }
}

const total = Object.keys(cases).length;
console.log(`\n${total - failed}/${total} role test cases passed.`);
if (failed) process.exit(1);
