export interface Settings {
  password: string;
  /** The folder with the maps. */
  maps: string;
  port: number;
  /** Null if agents cannot connect. */
  agentKey: string | null;
  /** Null for the one the system has. */
  timeZone: string | null;
}

const SHORTEST_KEY = 24;

/** Throws an error with a message for the person who starts the app. */
export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const { MINDMAP_PASSWORD: password, MINDMAP_MAPS: maps = '/maps', PORT = '3000', MINDMAP_AGENT_KEY: agentKey } = env;
  if (!password) throw new Error('Set MINDMAP_PASSWORD to the password you want to sign in with.');
  const settings = { password, maps, port: Number(PORT) };
  if (!agentKey) return { ...settings, agentKey: null, timeZone: null };

  if (agentKey.length < SHORTEST_KEY || !/^[\x21-\x7e]+$/.test(agentKey)) {
    throw new Error(`MINDMAP_AGENT_KEY needs at least ${SHORTEST_KEY} characters, and only plain letters, digits and signs. This makes one: openssl rand -hex 24`);
  }
  return { ...settings, agentKey, timeZone: timeZoneIn(env) };
}

/** In a container the system's own zone is nearly always UTC, and days of tasks would be off by one. */
function timeZoneIn({ MINDMAP_TIME_ZONE: wanted, MINDMAP_IN_CONTAINER: isInContainer }: NodeJS.ProcessEnv): string | null {
  const example = 'such as MINDMAP_TIME_ZONE=Europe/Berlin';
  if (!wanted) {
    if (isInContainer) throw new Error(`With MINDMAP_AGENT_KEY, also set MINDMAP_TIME_ZONE to your time zone, ${example}. Agents need it to get the days of tasks right.`);
    return null;
  }
  try {
    if (!/^[a-z]/i.test(wanted)) throw new RangeError('An offset, which would mean the opposite to the system.');
    return new Intl.DateTimeFormat('en', { timeZone: wanted }).resolvedOptions().timeZone;
  } catch {
    throw new Error(`There is no time zone "${wanted}". Set MINDMAP_TIME_ZONE to a name with a region and a city, ${example}.`);
  }
}
