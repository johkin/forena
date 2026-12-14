import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SkillsExtension, memorySkillFiles } from '@modelcontextprotocol/server/ext/skills';
import { z } from 'zod';

const names = ['forena-aktiviteter', 'forena-narvaro'];
let catalogPromise;

// Only these checked-in files are served. The caller selects a skill name,
// never a filesystem path. The SDK hashes the same bytes that readers receive.
async function loadCatalog() {
  const files = {};
  for (const name of names) {
    const path = name + '/SKILL.md';
    files[path] = await readFile(join(process.cwd(), 'tools/forena-skills/skills', path));
  }
  const extension = await SkillsExtension.load(memorySkillFiles(files), { strict: true });
  const guide = {
    name: 'get_workflow_skill',
    description: 'Hämta Förenas skills med arbetsinstruktioner för aktiviteter och serier eller intern närvaro.',
    inputSchema: z.strictObject({ skill: z.enum(names) }),
    callable_via: 'call_tool',
    handler({ skill }) {
      return { content: [{ type: 'text', text: files[skill + '/SKILL.md'].toString('utf8') }] };
    },
  };
  return { extension, guide };
}

export function workflowSkills() {
  if (!catalogPromise) {
    catalogPromise = loadCatalog().catch(error => {
      catalogPromise = undefined;
      throw error;
    });
  }
  return catalogPromise;
}
