// Runs named test cases one after another and prints PASS / FAIL.
export async function runCases(label, cases) {
  let failed = 0;
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run();
      console.log(`PASS  ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL  ${name}: ${err.message}`);
    }
  }
  const total = Object.keys(cases).length;
  console.log(`\n${total - failed}/${total} ${label} test cases passed.`);
  if (failed) process.exitCode = 1;
}
