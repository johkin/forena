import type { SignalEvaluationContext, SignalWork } from "./capability-signals.ts";

interface WorkerClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export function postgresSignalWork(client: WorkerClient): SignalWork {
  return {
    async consumeResponseEvents() {
      const result = await client.rpc("consume_signal_domain_events", { batch_size: 500 });
      if (result.error) throw new Error("Could not consume signal events");
    },
    async claimActivities() {
      const result = await client.rpc("claim_signal_contexts", { batch_size: 100 });
      if (result.error || !Array.isArray(result.data)) throw new Error("Could not claim signal evaluation");
      return result.data as SignalEvaluationContext[];
    },
    async apply(evaluations) {
      const result = await client.rpc("apply_signal_evaluations", { evaluations });
      if (result.error || typeof result.data !== "number") throw new Error("Could not persist signals");
      return result.data;
    },
  };
}
