"use client";

/**
 * Settings -> AI key panel (BP-03a, contract KEY.save / KEY.remove / KEY.help). The founder
 * pastes their own Anthropic key once; "Save and test" stores it (in the separate key store,
 * never the database) and makes one tiny model call to confirm it works. Only a masked form of
 * the key is ever shown. Help is the same guide as setup's "Connect Claude" step (D264).
 */
import { Button } from "./Button";
import { ClaudeGuide } from "./ClaudeGuide";

export interface AiKeyPanelProps {
  keyMasked: string | null;
  status: string | null;
  showHelp: boolean;
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onRemove: () => void;
  onHelp: () => void;
}

export function AiKeyPanel(props: AiKeyPanelProps) {
  return (
    <section aria-labelledby="ai-key-h">
      <h2 id="ai-key-h">Your Anthropic API key</h2>
      <p className="wrap">
        Your agents use your own Anthropic key, sent straight from this browser to Anthropic. We never see it, and it
        is never written to your database or a backup.
      </p>
      <label htmlFor="ai-key-input">Anthropic key</label>
      <input
        id="ai-key-input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <div className="stack">
        <Button contract="KEY.save" primary onClick={props.onSave}>
          Save and test
        </Button>
        <Button contract="KEY.remove" onClick={props.onRemove}>
          Remove key
        </Button>
        <Button contract="KEY.help" onClick={props.onHelp} ariaExpanded={props.showHelp} ariaControls="ai-key-help">
          How do I get a key?
        </Button>
      </div>
      <p className="notice">
        {props.keyMasked ? `Saved key: ${props.keyMasked}` : "No key saved yet."}
      </p>
      {props.status ? <p role="status">{props.status}</p> : null}
      {props.showHelp ? (
        <div id="ai-key-help" className="wrap">
          <ClaudeGuide paste="Paste it in the Anthropic key field above, then press Save and test." />
        </div>
      ) : null}
    </section>
  );
}
