/**
 * The addresses a call connects through, asked for ahead of time so that
 * starting or answering one does not wait for them.
 */
import { CallsService } from "../../services/misc.service";

/** relay passwords last twelve hours; this stays well inside that */
const KEPT_MS = 60 * 60 * 1000;
/** without a relay the answer may be a stand-in, so it is asked again soon */
const BRIEFLY_MS = 60 * 1000;

type Servers = Awaited<ReturnType<typeof CallsService.iceServers>>;

let kept: { token: string | null; until: number; value: Promise<Servers> } | undefined;

const relayed = ({ iceServers }: Servers) =>
  iceServers.some((s) => [s.urls].flat().some((u) => u.startsWith("turn")));

export function iceServers(): Promise<Servers> {
  // one account's relay password is not handed to the next to sign in
  const token = localStorage.getItem("access_token");
  if (kept && kept.token === token && Date.now() < kept.until) return kept.value;
  const value = CallsService.iceServers();
  const entry = { token, until: Date.now() + BRIEFLY_MS, value };
  kept = entry;
  value.then(
    (servers) => {
      if (relayed(servers)) entry.until = Date.now() + KEPT_MS;
    },
    () => {
      if (kept === entry) kept = undefined;
    },
  );
  return value;
}
