import { z } from "zod";
import {
  placeData, policyFeedback, selectionResult, type PlaceCommand, type PlaceData,
  type PlaceSuggestion, type SelectionResult, type PolicyFeedback,
} from "@/lib/activity-places";
import { notifyPersonalChange } from "@/lib/personal-changes";

export type PlaceActions = {
  read: () => Promise<PlaceData>;
  write: (command: PlaceCommand) => Promise<PlaceData>;
  suggest: (command: PlaceSuggestion) => Promise<SelectionResult>;
  feedback: (typeId: string, text: string, signal: AbortSignal) => Promise<PolicyFeedback>;
};

export type SavePlaces = (command: PlaceCommand, success: string) => Promise<boolean>;

export function placeActions(teamId: string): PlaceActions {
  async function request<T>(schema: z.ZodType<T>, command?: object, signal?: AbortSignal) {
    const response = await fetch(`/api/teams/${teamId}/activity-places`, command ? {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command), signal,
    } : { cache: "no-store" });
    const body: unknown = await response.json();
    if (!response.ok) {
      const result = z.object({ error: z.string() }).safeParse(body);
      throw new Error(result.success ? result.data.error : "Det gick inte att hämta aktuella platser.");
    }
    const result = z.object({ data: schema }).safeParse(body);
    if (!result.success) throw new Error("Svaret kunde inte läsas. Uppdatera platserna och kontrollera resultatet.");
    return result.data.data;
  }

  return {
    read: () => request(placeData),
    async write(command) {
      const data = await request(placeData, command);
      notifyPersonalChange("activities");
      return data;
    },
    suggest: command => request(selectionResult, command),
    feedback: (typeId, text, signal) => request(policyFeedback, { op: "feedback", typeId, text }, signal),
  };
}
