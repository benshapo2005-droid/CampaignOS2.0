export class CampaignNotFoundError extends Error {
  readonly code = "CAMPAIGN_NOT_FOUND";
}

export class StorageUnavailableError extends Error {
  readonly code = "STORAGE_UNAVAILABLE";
}
