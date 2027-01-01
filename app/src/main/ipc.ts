// Every call the window may make (preload.ts names them), registered before its page is loaded. Each subject registers its own.
import { registerBoardIpc } from "./board/board";
import { registerBoardHand } from "./board/boardHand";
import { registerAlarmsIpc } from "./chat/alarms";
import { registerCallIpc } from "./chat/callPerson";
import { registerDeliveryIpc } from "./chat/chatDelivery";
import { registerChatImageIpc } from "./chat/chatImages";
import { registerChatIpc } from "./chat/chatMessages";
import { registerChatPauseIpc } from "./chat/chatReading";
import { registerSettingsIpc } from "./core/settings";
import { registerLanguageIpc } from "./core/strings";
import { registerUpdateIpc } from "./core/updates";
import { registerExpertsIpc } from "./experts/expertIpc";
import { registerFlowIpc } from "./flow/flowIpc";
import { registerFetchIpc } from "./git/gitFetch";
import { registerGitPanelIpc } from "./git/gitPanel";
import { registerJumpIpc } from "./git/jump";
import { registerWaitIpc } from "./git/moveWaits";
import { registerBranchIpc } from "./git/reviewBranch";
import { registerVersionsIpc } from "./git/tabVersions";
import { registerAutopauseIpc } from "./members/autopause";
import { registerClaudeModelsIpc } from "./members/claudeModels";
import { registerModelIpc } from "./members/codexProgram";
import { registerLimitsIpc } from "./members/limits";
import { registerMemberIpc } from "./members/memberIpc";
import { registerSubsIpc } from "./members/subLogin";
import { registerNewProjectIpc } from "./projects/newProject";
import { registerAccountsIpc } from "./projects/projectAccounts";
import { registerFilesIpc } from "./projects/projectFiles";
import { registerProjectToolsIpc } from "./projects/projectTools";
import { registerProjectsIpc } from "./projects/projects";
import { registerSlashIpc } from "./projects/slashCommands";
import { registerWorkFolderIpc } from "./projects/workFolder";
import { registerReportIpc } from "./reports/problemReports";
import { registerGrabKeyIpc } from "./result/grabKey";
import { registerResultIpc } from "./result/resultPage";
import { registerResultToolsIpc } from "./result/resultTools";
import { registerEarlierTabsIpc } from "./tabs/earlierTabs";
import { registerTabIpc } from "./tabs/openTab";
import { registerTitleIpc } from "./tabs/tabTitle";
import { registerTransferIpc } from "./tabs/tabTransfer";
import { registerTeamsIpc } from "./tabs/teams";
import { registerTemplateIpc } from "./tabs/templates";
import { registerVoiceIpc } from "./voice/voice";
import { registerGuideIpc } from "./window/guide";
import { registerWindowIpc } from "./window/mainWindow";
import { registerSkinsIpc } from "./window/skinStore";
import { registerWindowStateIpc } from "./window/windowState";

/** project: a folder given on the command line, opened alone. */
export function registerIpc(project: string | undefined) {
  registerWindowIpc();
  registerCallIpc();
  registerSettingsIpc();
  registerLanguageIpc();
  registerSkinsIpc();
  registerGuideIpc();
  registerUpdateIpc();
  registerWorkFolderIpc();

  registerWindowStateIpc(project);
  registerTabIpc();
  registerTitleIpc();
  registerEarlierTabsIpc();
  registerTransferIpc();
  registerTeamsIpc();
  registerTemplateIpc();
  registerFlowIpc();
  registerExpertsIpc();
  registerVersionsIpc();

  registerMemberIpc();
  registerModelIpc();
  registerClaudeModelsIpc();
  registerSubsIpc();
  registerLimitsIpc();
  registerAutopauseIpc();

  registerChatIpc();
  registerChatImageIpc();
  registerChatPauseIpc();
  registerAlarmsIpc();
  registerDeliveryIpc();
  registerVoiceIpc();

  registerBoardIpc();
  registerBoardHand();
  registerResultIpc();
  registerGrabKeyIpc();
  registerResultToolsIpc();

  registerProjectsIpc();
  registerNewProjectIpc();
  registerAccountsIpc();
  registerProjectToolsIpc();
  registerFilesIpc();
  registerSlashIpc();

  registerGitPanelIpc();
  registerFetchIpc();
  registerJumpIpc();
  registerWaitIpc();
  registerBranchIpc();

  registerReportIpc();
}
