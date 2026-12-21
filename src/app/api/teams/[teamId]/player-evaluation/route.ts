import { evaluationHandler } from "@/capabilities/player-evaluation/server";

export const GET = evaluationHandler("read");
export const PUT = evaluationHandler("configure");
