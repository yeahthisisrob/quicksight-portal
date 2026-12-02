/**
 * Metadata sync config. Off unless Settings turns it on: it is the one part
 * of the portal that writes outside QuickSight, into Glue and SageMaker
 * Unified Studio, so a deployment opts in. It reads the SMUS snapshot, so it
 * also needs SMUS configured.
 */
import { settingsStore } from '../services/settings/SettingsStore';
import { getSmusConfig } from './smusConfig';

export interface MetadataSyncConfig {
  /** On in Settings and SMUS configured: a pass can run. */
  enabled: boolean;
  /** What Settings says, whether or not SMUS is there to read. */
  turnedOn: boolean;
  smusConfigured: boolean;
  /** Projects to sync: every table asset each one owns, published or not. */
  projectIds: string[];
  /** Also sync the published listings the portal reads (its SMUS export). */
  includeListings: boolean;
  /** Who settles a field two places disagree on: a person, or the kind of place that wins. */
  survivorship: 'steward' | 'smus' | 'glue';
}

const survivorshipOf = (value: unknown): MetadataSyncConfig['survivorship'] =>
  value === 'smus' || value === 'glue' ? value : 'steward';

export function getMetadataSyncConfig(): MetadataSyncConfig {
  const turnedOn = settingsStore.get('metadataSync.enabled') === true;
  const smusConfigured = getSmusConfig().enabled;
  return {
    enabled: turnedOn && smusConfigured,
    turnedOn,
    smusConfigured,
    projectIds: settingsStore.getList('metadataSync.projectIds'),
    includeListings: settingsStore.get('metadataSync.includeListings') !== false,
    survivorship: survivorshipOf(settingsStore.get('metadataSync.survivorship')),
  };
}
