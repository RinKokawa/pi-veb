import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
export const primary = 'desk-fixture/desk-test',
  alternate = 'desk-fixture/nested/alt',
  other = 'local-review/reviewer';
export const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
export const jsonFile = (path, data) => writeFile(path, JSON.stringify(data));
export async function populate(f, withMiniMax = false) {
  const path = join(f.agentDir, 'models.json'),
    cfg = await readJSON(path),
    p = cfg.providers['desk-fixture'];
  p.name = 'Local Studio';
  p.models[0].name = 'Desk Test';
  p.models[0].reasoning = true;
  p.models[0].contextWindow = 128000;
  p.models.push({ id: 'nested/alt', name: 'Alternative', contextWindow: 96000, reasoning: true });
  cfg.providers['local-review'] = {
    ...p,
    name: 'Review Studio',
    models: [{ id: 'reviewer', name: 'Reviewer' }],
  };
  if (withMiniMax) cfg.providers['minimax-cn'] = { apiKey: 'fixture-quota-only' }; // Built-in models, no real account. Never used for chat.
  await jsonFile(path, cfg);
  const settings = join(f.agentDir, 'settings.json');
  await jsonFile(settings, {
    ...(await readJSON(settings)),
    enabledModels: [
      'desk-fixture/**:high',
      other,
      'signed-out-provider/*',
      ...(withMiniMax ? ['minimax-cn/*'] : []),
    ],
  });
  return { path, settings };
}
