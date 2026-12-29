// @ts-check

export { originalDifficultyMetadata } from "./source-material.js";
export { parseBeatMapDifficulty, AuthoringParseError } from "./beatmap.js";
export { canonicalJson, prefixedSha256, sha256Hex } from "./canonical.js";
export { convertDifficulty, reprocessBoxingChart } from "./converter.js";
export { bakeMusicalVariantPlan, bakeAuthoredVariantPlan, bakeAuthoredStanceActions } from "./musical-variant-planner.js";
export { musicalVariantAnnotationsSchema, musicalVariantAnnotationsV3Schema, musicalVariantAnnotationsV4Schema, validateMusicalVariantAnnotations } from "./musical-variant-annotations.js";
export { canonicalConverterProfile, converterProfileClass, normalizeConverterProfile, prototypeReachConverterProfile } from "./converter-profile.js";
export {
  boxingPrototypeContractId,
  cutFamilyRecipeId,
  recipeDefinitions,
  rowFamilyRecipeId,
  rulesetDefinitions,
  semanticTrackRulesetId,
  spatialGridRulesetId
} from "./definitions.js";
export { exportAuthoredPackage, inspectAuthoredPackageExport } from "./export.js";
export { authoredPackageSchemaId, authoredPackageSchemaVersion, authoredPackageVersion, flowChartSchemaId, flowChartSchemaVersion, flowCollidersRulesetId, flowGridRulesetId, flowRulesetVariants } from "./flow-contract.js";
export { semanticParityHash, semanticParityProjection } from "./parity.js";
export {
  authoringDatabaseName,
  authoringDatabaseVersion,
  authoringPersistenceNamespace,
  createIndexedDbPersistenceAdapter,
  createMemoryPersistenceAdapter
} from "./persistence.js";
export { createAeroWebContentAuthoringService } from "./service.js";
export { prepareAllStandardSourceMaterials, prepareSourceMaterial, standardDifficultyOrder } from "./source-material.js";
export { beatSaberSpawnTimingConstants, deriveBeatSaberSpawnTiming, verifyBeatSaberSpawnTiming } from "./spawn-timing.js";
export { validateAuthoredPackage } from "./validator.js";
export {
  authoringWorkerProtocolVersion,
  createBrowserAuthoringWorkerAdapter,
  createInlineAuthoringWorkerAdapter,
  executeWorkerConversion,
  readFailureText,
  workerCrashMessage,
  workerFailureCode,
  workerFailureMessage
} from "./worker-protocol.js";

/** @type {"aero.web.content-authoring"} */
export const aeroWebContentAuthoringPackageId = "aero.web.content-authoring";
/** @type {"aero.content.authoring"} */
export const aeroWebContentAuthoringServiceId = "aero.content.authoring";
/** @type {1} */
export const aeroWebContentAuthoringContractVersion = 1;

export function createAeroWebContentAuthoringServiceDescriptor() {
  return Object.freeze({
    packageId: aeroWebContentAuthoringPackageId,
    serviceId: aeroWebContentAuthoringServiceId,
    contractVersion: aeroWebContentAuthoringContractVersion,
    implementationState: "implemented",
    capabilities: Object.freeze({
      providerNeutralSourceInput: true,
      conversionWorker: true,
      cancellation: true,
      localPersistence: true,
      packageExport: true,
      sharedArrayBufferRequired: false
    })
  });
}
export { applyGeneratedAudioEdits, assembleGeneratedPackage, exportConvertedPackages, prepareGeneratedSong, renderGeneratedSong, GeneratedAssemblyError, generatedAudioManifestEntry, generatedAudioManifestSchema, readGeneratedAudioManifest, validateGeneratedAudioManifest, verifyGeneratedAudio } from "./generated-assembly.js";
export { createFfmpegWasmVorbisEncoder } from "./ffmpeg-wasm-encoder.js";
