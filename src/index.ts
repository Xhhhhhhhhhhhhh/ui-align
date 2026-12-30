export { compareImages } from './core/red-blue-overlay.js';
export { alignImages, detectThemePolarity, inspectImage } from './core/image-loader.js';
export { capturePage, findBrowserExecutable, orderRoutesForPlaywright } from './core/capture.js';
export {
  cropImage,
  parseBandString,
  parseRectString,
  renderCoordinateGrid,
  renderCropPreview,
} from './core/cropper.js';
export { locateAndCrop } from './core/locator.js';
export {
  checkInstalledSkills,
  findGlobalCliBinary,
  installSkill,
  resolveBundledSkillDir,
  uninstallSkill,
} from './core/installer.js';
export {
  AGENT_TARGETS,
  detectInstalledAgents,
  getAgentById,
  resolveAgentSkillPath,
  SKILL_NAME,
} from './registry/agents.js';
export type {
  AlignedImages,
  DiffGate,
  DiffOptions,
  DiffOutputs,
  DiffRect,
  DiffRegion,
  DiffRegionKind,
  DiffRegionShift,
  DiffResult,
  FitStrategy,
  ImageInfo,
  OverlayMode,
  SingleOverlayMode,
  SuggestedViewport,
  ThemePolarity,
} from './core/types.js';
export type { CaptureMockConfig, CaptureOptions, CaptureResult, MockRouteRule } from './core/capture.js';
export type { CropOptions, CropResult, GridResult, Rect } from './core/cropper.js';
export type { LocateAxis, LocateMatch, LocateOptions, LocateResult } from './core/locator.js';
export type { AgentDoctorStatus, InstalledEntry, InstallOptions, InstallResult } from './core/installer.js';
export type { AgentTarget } from './registry/agents.js';
