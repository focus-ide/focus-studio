// Which AI to take, in the "+" menus and on the start screen: those on this computer first, then the others, grey, with the
// page of their developers that tells how to install them.
import type { FocusApi } from "../bridge.js";
import type { MemberKind, StartChoices } from "../tabTypes.js";
import { t } from "./i18n.js";
import { familyName, KINDS } from "./llmIcons.js";
import type { MenuItem } from "./members.js";

const INSTALL: Record<MemberKind, string> = {
  claude: "https://code.claude.com/docs/en/quickstart",
  codex: "https://learn.chatgpt.com/docs/codex/cli",
  gemini: "https://antigravity.google/docs/getting-started/?tab=cli",
};

/** What can be taken now, looked at each time it is shown; when it cannot be told, every AI is offered. */
export const startChoices = (api: FocusApi): Promise<StartChoices> =>
  api.startChoices().catch(() => ({ installed: { claude: true, codex: true, gemini: true }, teams: [] }));

/** An item for every kind of AI. here: the item of one that is on the computer. */
export function aiItems(api: FocusApi, c: StartChoices, here: (kind: MemberKind) => MenuItem): MenuItem[] {
  return [...KINDS.filter((k) => c.installed[k]).map(here), ...KINDS.filter((k) => !c.installed[k]).map((kind): MenuItem => ({
    kinds: [kind], note: t("ai.missing"), grey: true, tip: t("ai.missingTip", { name: familyName(kind) }), run: () => void api.openExternal(INSTALL[kind]),
  }))];
}
