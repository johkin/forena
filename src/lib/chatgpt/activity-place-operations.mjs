import { z } from 'zod';
import { inviteesScope, oauthScope } from '../../../tools/mcp-issuer/scopes.mjs';
import { placeCommand, placeFeedback, placeSuggestion } from '../activity-places';
import { runPlaceRequest, PlaceError } from '../activity-places-service';
import { teamInfo } from './activity-operations.mjs';
import { grantableScopes } from './consent-permissions.mjs';
import { permitsTeam } from './grant-scopes.mjs';

export class PlaceReviewError extends Error {}

const team = z.strictObject({ teamId: z.guid() });
const forTeam = request => request.omit({ op: true }).extend(team.shape);
const commands = new Map(placeCommand.options.map(schema => [schema.shape.op.value, forTeam(schema)]));
// The server determines everyone affected. A client cannot supply a subset of guests.
commands.set('withdraw', team.extend({ offerId: z.guid() }));
const operations = [
  {
    name: 'get_activity_place_policy', scope: 'places.read',
    description: 'Läs lagets urvalspolicy och jämförelseperiod för en aktivitetstyp. Utelämna typeId för alla typer.',
    inputSchema: team.extend({ typeId: z.guid().optional() }), execute: policies,
  },
  {
    name: 'review_activity_place_policy', scope: 'places.read',
    description: 'Få AI-återkoppling på en urvalspolicy i fritext. Tolka utkastet utan att spara eller välja spelare.',
    inputSchema: forTeam(placeFeedback),
    execute: (client, { teamId, ...draft }) => runPlaceRequest(client, teamId, { op: 'feedback', ...draft }),
  },
  {
    name: 'list_activity_place_offers', scope: 'places.read',
    description: 'Visa erbjudna aktivitetsplatser, lediga platser, sista svarstid, valbara lag och undergrupper.',
    inputSchema: team, execute: offers,
  },
  {
    name: 'suggest_activity_place_players', scope: 'places.suggest', additional: ['attendance.read', inviteesScope],
    description: 'Föreslå spelare eller ersättare ur en undergrupp för ett eller flera erbjudanden. Ange tom text för standardurval. Inga platser reserveras.',
    inputSchema: forTeam(placeSuggestion), execute: suggest,
  },
  {
    name: 'set_activity_place_policy', scope: 'places.manage', op: 'policy',
    description: 'Förhandsgranska lagets nya urvalspolicy. Ange text för custom, annars tom text.',
  },
  {
    name: 'offer_activity_places', scope: 'places.manage', op: 'offer',
    description: 'Förbered erbjudande per aktivitet. Ange antingen gemensam capacity eller capacity per lag. Sätt oanvända värden till null.',
  },
  {
    name: 'withdraw_activity_place_offer', scope: 'places.manage', op: 'withdraw', additional: [inviteesScope],
    description: 'Förbered att dra tillbaka ett erbjudande från det arrangerande laget. Granska gästerna i Förena. Vid godkännande avbokas och aviseras de. Aktiviteten finns kvar.',
  },
  {
    name: 'confirm_activity_places', scope: 'places.manage', op: 'confirm', additional: [inviteesScope],
    description: 'Förbered uttagning och kallelser för spelare eller ersättare. Ange vald groupId och en ny responseDueAt efter ordinarie svarstid. Godkänn i Förena.',
  },
];

const changes = new Map(operations.filter(item => item.op).map(item => [item.name, item]));
export const placeChange = name => changes.get(name);

const read = (client, teamId) => runPlaceRequest(client, teamId, { op: 'read' });
const policyFor = (data, typeId) => data.policies.find(item => item.typeId === typeId)
  ?? { typeId, mode: 'fair', months: 6, text: '' };

function required(items, id, message) {
  const match = items.find(item => item.id === id);
  if (!match) throw new PlaceReviewError(message);
  return match;
}

async function policies(client, { teamId, typeId }) {
  const data = await read(client, teamId);
  const types = typeId ? [required(data.types, typeId, 'Aktivitetstypen är inte tillgänglig.')] : data.types;
  return { teamId, policies: types.map(type => ({ type: type.name, ...policyFor(data, type.id) })) };
}

async function offers(client, { teamId }) {
  const data = await read(client, teamId);
  // A read grant does not include reservations, individual answers or scheduling conflicts.
  return {
    teamId, timeZone: data.timeZone, teams: data.teams, groups: data.groups, activities: data.activities,
    offers: data.offers.map(({ id, host, teams, activity, capacity, available, stopped }) =>
      ({ id, host, teams, activity, capacity, available, stopped })),
  };
}

function incoming(data, teamId, offerId) {
  const offer = required(data.offers, offerId, 'Erbjudandet är inte längre tillgängligt.');
  if (offer.host.id === teamId || !offer.teams.some(team => team.id === teamId))
    throw new PlaceReviewError('Det egna laget måste vara inbjudet.');
  return offer;
}

function members(data, groupId) {
  if (!groupId) return data.players;
  required(data.groups, groupId, 'Undergruppen är inte längre tillgänglig.');
  return data.players.filter(player => player.groupIds.includes(groupId));
}

function playerFor(players, id) {
  return required(players, id, 'Spelaren tillhör inte längre det valda urvalet.');
}

async function suggest(client, { teamId, ...input }) {
  const data = await read(client, teamId);
  const players = members(data, input.groupId);
  const result = await runPlaceRequest(client, teamId, { op: 'suggest', ...input });
  const proposals = result.proposals.map(proposal => {
    const offer = incoming(data, teamId, proposal.offerId);
    return {
      ...proposal,
      players: proposal.players.map(({ personId, reason }) => ({
        personId, name: playerFor(players, personId).name, reason,
        conflicts: offer.conflicts.filter(conflict => conflict.personId === personId),
      })),
    };
  });
  return { teamId, groupId: input.groupId, clarification: result.clarification, proposals };
}

const modes = { fair: 'Rättvis fördelning', attendance: 'Prioritera träningsnärvaro', custom: 'Egen policy' };
const titles = { policy: 'Ändra urvalspolicy', offer: 'Erbjud aktivitetsplatser', confirm: 'Bekräfta uttagning och kallelser' };

function policyLine(policy) {
  return [modes[policy.mode], policy.months + ' månader', policy.text].filter(Boolean).join(' · ');
}

function inviteTiming(activity, requested, now) {
  const ordinary = Date.parse(activity.responseDueAt);
  const startsAt = Date.parse(activity.startsAt);
  const due = requested ? Date.parse(requested) : ordinary;
  const planned = Date.parse(activity.invitationSendAt);
  const scheduled = planned > now;
  if (requested && ordinary > now) throw new PlaceReviewError('Ordinarie svarstid gäller fortfarande.');
  if (!(due > now && due <= startsAt) || (scheduled && due <= planned))
    throw new PlaceReviewError('Välj en giltig sista svarstid efter utskicket och senast vid aktivitetens start.');
  return { sendAt: scheduled ? activity.invitationSendAt : null, responseDueAt: requested ?? activity.responseDueAt };
}

// Build the same deterministic plan at staging, opening and approval. The review
// service binds the exact command and the relevant current state to the link.
export async function preparePlacePlan(client, operation, input) {
  const { teamId, ...values } = commands.get(operation.op).parse(input);
  const info = await teamInfo(client, teamId);
  const data = await read(client, teamId);
  const now = Date.now();
  const format = new Intl.DateTimeFormat('sv-SE', { timeZone: info.timeZone, dateStyle: 'short', timeStyle: 'short' });
  const local = value => format.format(new Date(value));
  const occurrences = [];
  const lines = [[info.clubName, info.teamName, info.timeZone].join(' · ')];
  if (operation.op === 'withdraw') {
    const offer = required(data.offers, values.offerId, 'Erbjudandet är inte längre tillgängligt.');
    if (offer.host.id !== teamId) throw new PlaceReviewError('Endast arrangören kan dra tillbaka erbjudandet.');
    const guests = offer.reservations.toSorted((a, b) => a.personId.localeCompare(b.personId));
    const command = placeCommand.parse({ op: 'withdraw', offerId: offer.id, personIds: guests.map(guest => guest.personId) });
    const { activity } = offer;
    lines.push(
      [activity.title, local(activity.startsAt), activity.location].filter(Boolean).join(' · '),
      'Erbjudandet dras tillbaka för ' + offer.teams.map(team => team.name).sort().join(', ') + '.',
      'Själva aktiviteten och lagets ordinarie kallelser finns kvar.',
    );
    if (guests.length) {
      lines.push(
        'Alla gäster nedan avbokas, även de som redan har tackat ja. Gästerna och deras vårdnadshavare aviseras.',
        ...guests.map(guest => guest.name),
      );
    } else {
      lines.push('Inga gäster har reserverade platser.');
    }
    return {
      ...info, action: 'places', command, occurrences: [activity], count: 1,
      preview: { title: guests.length ? 'Dra tillbaka erbjudandet och avboka gästerna' : 'Dra tillbaka erbjudandet', lines },
    };
  }
  const command = placeCommand.parse({ op: operation.op, ...values });
  const plan = { ...info, action: 'places', command, occurrences, preview: { title: titles[command.op], lines } };
  if (command.op === 'policy') {
    const type = required(data.types, command.policy.typeId, 'Aktivitetstypen är inte tillgänglig.');
    plan.previous = policyFor(data, type.id);
    lines.push(type.name, 'Nuvarande policy: ' + policyLine(plan.previous), 'Ny policy: ' + policyLine(command.policy));
  }
  if (command.op === 'offer') {
    if (new Set(command.teams.map(team => team.teamId)).size !== command.teams.length)
      throw new PlaceReviewError('Ange varje inbjudet lag en gång.');
    lines.push(command.capacity ? command.capacity + ' gemensamma platser per tillfälle' : 'Platser per lag och tillfälle');
    for (const team of command.teams) {
      if ((team.capacity === null) === (command.capacity === null))
        throw new PlaceReviewError('Välj gemensam pott eller platser per lag.');
      const invited = required(data.teams, team.teamId, 'Ett valt lag kan inte bjudas in.');
      lines.push(team.capacity ? invited.name + ' · ' + team.capacity + ' platser' : invited.name);
    }
    for (const id of command.activityIds) {
      const activity = required(data.activities, id, 'Aktiviteten är inte tillgänglig för ett nytt erbjudande.');
      const timing = inviteTiming(activity, undefined, now);
      lines.push([activity.title, local(activity.startsAt), 'Sista svarstid ' + local(timing.responseDueAt)].join(' · '));
      occurrences.push(activity);
    }
  }
  if (command.op === 'confirm') {
    const players = members(data, command.groupId);
    if (command.groupId) lines.push('Undergrupp: ' + data.groups.find(group => group.id === command.groupId).name);
    if (new Set(command.assignments.map(item => item.offerId)).size !== command.assignments.length)
      throw new PlaceReviewError('Ange varje erbjudande en gång.');
    for (const item of command.assignments) {
      const offer = incoming(data, teamId, item.offerId);
      if (item.personIds.length > offer.available)
        throw new PlaceReviewError('Det finns inte tillräckligt många lediga platser kvar. Gör en ny uttagning.');
      const timing = inviteTiming(offer.activity, item.responseDueAt, now);
      const send = timing.sendAt ? 'Kallelse ' + local(timing.sendAt) : 'Kallelse direkt vid godkännande';
      lines.push(
        [offer.host.name, offer.activity.title, local(offer.activity.startsAt)].join(' · '),
        [item.personIds.length + ' av ' + offer.available + ' lediga platser', send,
          'Sista svarstid ' + local(timing.responseDueAt)].join(' · '),
      );
      for (const personId of item.personIds) {
        const player = playerFor(players, personId);
        if (offer.unavailableIds?.includes(personId))
          throw new PlaceReviewError('En vald spelare har redan en kallelse eller plats vid detta tillfälle.');
        lines.push(player.name + ' · ' + personId);
        for (const clash of offer.conflicts.filter(row => row.personId === personId).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt))) {
          lines.push('Tidskrock för ' + player.name + ' · ' + local(clash.startsAt) + ' – ' + local(clash.endsAt));
        }
      }
      occurrences.push({ ...offer.activity, ...timing, ordinaryDeadline: offer.activity.responseDueAt, offerId: item.offerId });
    }
  }
  return { ...plan, count: occurrences.length };
}

export function placeCatalog(client, binding, reviews) {
  return operations.filter(item => (item.additional ?? []).every(scope => binding.scopes.includes(scope))).map(operation => {
    const { name, scope, description, execute, op } = operation;
    return {
      name, scope, description,
      inputSchema: operation.inputSchema ?? commands.get(op),
      callable_via: execute ? 'call_tool' : 'stage_tool',
      async handler(args) {
        try {
          const session = await client.auth.getUser(binding.accessToken);
          if (!permitsTeam(binding, args.teamId) || !binding.scopes.includes(oauthScope(scope)) ||
              session.error || session.data.user?.id !== binding.userId ||
              !(await grantableScopes(client, binding.userId, [scope], args.teamId)).includes(scope))
            throw new PlaceReviewError('Åtkomst saknas.');
          const result = execute ? await execute(client, args)
            : await reviews.stage(binding, name, args, await preparePlacePlan(client, operation, args));
          return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (error) {
          const text = error instanceof PlaceReviewError || error instanceof PlaceError ? error.message
            : 'Kunde inte utföra åtgärden. Kontrollera åtkomst och aktuella uppgifter i Förena.';
          return { isError: true, content: [{ type: 'text', text }] };
        }
      },
    };
  });
}
