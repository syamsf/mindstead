/** Something an agent asked for that is not possible. The message is a sentence for the agent. */
export class AgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentError';
  }
}
