/**
 * First-run card "What the agent does / never does" (F-S1-07, SETUP.agentcard.ok). Shown on
 * the first visit to Today; "Got it" closes it and saves the seen flag. Help reopens the same
 * card (HELP.agentcard) without changing anything.
 */
import { AGENT_CARD } from "@/lib/setup/agent-card";
import { Button } from "../ds/Button";

export function AgentCard({ onOk }: { onOk: () => void }) {
  return (
    <section className="card" aria-labelledby="agent-card-h">
      <h2 id="agent-card-h">{AGENT_CARD.title}</h2>
      <ul className="plain-list">
        {AGENT_CARD.does.map((line) => (
          <li key={line} className="wrap">
            {line}
          </li>
        ))}
      </ul>
      <h3>What it never does</h3>
      <ul className="plain-list">
        {AGENT_CARD.never.map((line) => (
          <li key={line} className="wrap">
            {line}
          </li>
        ))}
      </ul>
      <div className="action-row">
        <Button contract="SETUP.agentcard.ok" primary onClick={onOk}>
          Got it
        </Button>
      </div>
    </section>
  );
}
