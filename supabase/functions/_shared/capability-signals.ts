import type { CapabilityContext, CapabilitySignal } from "./capability-types.ts";
import { getDisciplineRuntime } from "./disciplines/registry.ts";

export type SignalEvaluationContext = {
  activityId: string;
  revision: number;
  contexts: CapabilityContext[];
};

export function evaluateActivitySignals(input: SignalEvaluationContext) {
  const nextEvaluations: string[] = [];
  const signals = input.contexts.flatMap(context => {
    const runtime = getDisciplineRuntime(context.disciplineKey, context.disciplineVersion);
    const registered = runtime?.definition.capabilities.some(item => item.id === context.definition.id
      && item.version === context.definition.version);
    const capability = runtime?.capabilities.find(item => item.id === context.definition.id
      && item.version === context.definition.version);
    // Unsupported code is a failed evaluation, not proof that a problem is solved.
    if (!registered || !capability) throw new Error("Unsupported signal capability");
    const next = capability.nextSignalEvaluationAt(context);
    if (next !== null) {
      if (!Number.isFinite(Date.parse(next)) || Date.parse(next) <= Date.parse(context.evaluatedAt)) {
        throw new Error("Invalid signal evaluation time");
      }
      nextEvaluations.push(next);
    }
    const signal: CapabilitySignal | null = capability.evaluateSignal(context);
    return signal ? [{ ...signal, disciplineKey: context.disciplineKey,
      disciplineVersion: context.disciplineVersion }] : [];
  });
  const nextEvaluationAt = nextEvaluations.length
    ? new Date(Math.min(...nextEvaluations.map(value => Date.parse(value)))).toISOString() : null;
  return { activityId: input.activityId, revision: input.revision, nextEvaluationAt, signals };
}

export type SignalEvaluation = ReturnType<typeof evaluateActivitySignals>;

/** Only the worker adapter owns a database client. Package code receives facts only. */
export interface SignalWork {
  consumeResponseEvents(): Promise<void>;
  claimActivities(): Promise<SignalEvaluationContext[]>;
  apply(evaluations: SignalEvaluation[]): Promise<number>;
}

export async function processCapabilitySignals(work: SignalWork) {
  await work.consumeResponseEvents();
  let processed = 0;
  for (let page = 0; page < 5; page++) {
    const contexts = await work.claimActivities();
    if (!contexts.length) break;
    processed += await work.apply(contexts.map(evaluateActivitySignals));
  }
  return { processed };
}
