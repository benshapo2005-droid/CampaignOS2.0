export class CampaignNotFoundError extends Error {
  readonly code = "CAMPAIGN_NOT_FOUND";
}

export class StorageUnavailableError extends Error {
  readonly code = "STORAGE_UNAVAILABLE";
}

export class NativeCapabilityUnavailableError extends Error {
  readonly code = "NATIVE_CAPABILITY_UNAVAILABLE";
}
