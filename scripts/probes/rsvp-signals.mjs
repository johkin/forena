// Run once against a freshly migrated, disposable local project named forena-rsvp-pilot.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { evaluateActivitySignals, processCapabilitySignals } from "../../supabase/functions/_shared/capability-signals.ts";

function sql(statement, variables = {}) {
  const args = Object.entries(variables).flatMap(([key, value]) => ["-v", key + "=" + value]);
  const child = spawn("docker", ["exec", "-i", "supabase_db_forena-rsvp-pilot", "psql",
    "-XqAt", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", ...args]);
  let output = "", error = "";
  child.stdout.on("data", data => { output += data; });
  child.stderr.on("data", data => { error += data; });
  child.stdin.end(statement);
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(output.trim()) : reject(new Error(error)));
  });
}

// Reuse the same synthetic fixture as pgTAP. Each worker call has its own DB transaction.
const fixture = await readFile(new URL("../../supabase/tests/capability_signals_test.sql", import.meta.url), "utf8");
const setup = fixture.match(/insert into auth\.users[\s\S]+?(?=create temporary table signal_claim)/);
assert.ok(setup);
assert.equal(await sql("select count(*) from public.activities;"), "0", "Use a fresh disposable database");
await sql("begin;\n" + setup[0] + "\ncommit;");
const activity = "fc600000-0000-4000-8000-000000000001";
const work = {
  consumeResponseEvents: () => sql("set role service_role; select public.consume_signal_domain_events(500);"),
  claimActivities: async () => JSON.parse(await sql("set role service_role; select public.claim_signal_contexts(100);")),
  apply: async evaluations => Number(await sql("set role service_role; select public.apply_signal_evaluations(:'batch'::jsonb);",
    { batch: JSON.stringify(evaluations) })),
};
const [before] = await work.claimActivities();
assert.equal(before.activityId, activity);
const family = "set role authenticated; set request.jwt.claim.sub='fc000000-0000-4000-8000-000000000002';";
const answer = family + `update public.invitations set response='accepted', responded_at=now() where activity_id='${activity}';`;
const events = `select count(*) from private.activity_domain_events where activity_id='${activity}';`;
await sql(answer.replace("fc000000-0000-4000-8000-000000000002", "fc000000-0000-4000-8000-000000000099"));
assert.equal(await sql(events), "0");
const revision = `select revision from private.signal_evaluation_queue where activity_id='${activity}';`;
await sql("begin; " + answer + " rollback;");
assert.equal(Number(await sql(revision)), before.revision);
assert.equal(await sql(events), "0");
await sql(answer);
const changedRevision = await sql(revision);
await sql(answer);
assert.equal(await sql(revision), changedRevision);
assert.equal(await sql(events), "1");
assert.equal(await work.apply([evaluateActivitySignals(before)]), 0);
const counts = await Promise.all([work.consumeResponseEvents(), work.consumeResponseEvents()]);
assert.deepEqual(counts.sort(), ["0", "1"]);
await sql(answer.replace("response='accepted'", "response='declined'"));
await sql(answer);
assert.equal(await sql(events), "3");
const workers = await Promise.all([processCapabilitySignals(work), processCapabilitySignals(work)]);
assert.ok(workers.some(worker => worker.processed > 0));
const state = await sql(`select facts->>'acceptedPlayers', episode, revision from public.capability_signals where activity_id='${activity}';`);
assert.equal(state, "1|1|1");
assert.deepEqual(await processCapabilitySignals(work), { processed: 0 });
await assert.rejects(sql("set role authenticated; select public.claim_signal_contexts();"), /permission denied/i);
console.log("Passed: rollback, unchanged answer, stale revision, concurrent consumers and workers, persisted signal, replay and denied claim.");
