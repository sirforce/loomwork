/**
 * Integration test configuration
 * Configures test behavior, data volume, and API endpoints
 */

export interface IntegrationTestConfig {
  // API endpoints
  apiBaseUrl: string;
  adminBaseUrl: string;

  // Data volume
  volume: 'minimal' | 'moderate' | 'stress' | 'custom';
  customVolume?: VolumeConfig;

  // Test behavior
  cleanup: boolean;
  verbose: boolean;
  parallelism: number;
  timeout: number;

  // Existing resources (for reusing test data)
  existingTenantId?: string;
  existingReadToken?: string;
  existingWriteToken?: string;

  // Test phases to run
  phases: TestPhase[];

  // Report output
  reportFormat?: 'json' | 'text';
}

export interface VolumeConfig {
  pages: number;
  posts: number;
  collectionItems: number;
  mediaFiles: number;
}

export type TestPhase = 'setup' | 'seed' | 'verify' | 'write' | 'cleanup';

export const volumePresets: Record<'minimal' | 'moderate' | 'stress', VolumeConfig> = {
  minimal: {
    pages: 10,
    posts: 30,
    collectionItems: 10,
    mediaFiles: 5,
  },
  moderate: {
    pages: 50,
    posts: 400,
    collectionItems: 50,
    mediaFiles: 20,
  },
  stress: {
    pages: 200,
    posts: 4500,
    collectionItems: 300,
    mediaFiles: 100,
  },
};

export const defaultConfig: IntegrationTestConfig = {
  apiBaseUrl: process.env.CMS_API_URL || 'http://localhost:3800',
  adminBaseUrl: process.env.ADMIN_URL || 'http://localhost:3801',
  volume: 'moderate',
  cleanup: true,
  verbose: false,
  parallelism: 5,
  timeout: 30000,
  phases: ['setup', 'seed', 'verify', 'write', 'cleanup'],
  reportFormat: 'text',
};

export function getVolumeConfig(config: IntegrationTestConfig): VolumeConfig {
  if (config.volume === 'custom' && config.customVolume) {
    return config.customVolume;
  }
  return volumePresets[config.volume] || volumePresets.moderate;
}

export function parseCliArgs(args: string[]): Partial<IntegrationTestConfig> {
  const config: Partial<IntegrationTestConfig> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const nextArg = args[i + 1];

    switch (arg) {
      case '--volume':
        if (nextArg === 'minimal' || nextArg === 'moderate' || nextArg === 'stress' || nextArg === 'custom') {
          config.volume = nextArg;
          i++;
        }
        break;

      case '--pages':
        config.volume = 'custom';
        config.customVolume = config.customVolume || { pages: 50, posts: 400, collectionItems: 50, mediaFiles: 20 };
        config.customVolume.pages = parseInt(nextArg, 10);
        i++;
        break;

      case '--posts':
        config.volume = 'custom';
        config.customVolume = config.customVolume || { pages: 50, posts: 400, collectionItems: 50, mediaFiles: 20 };
        config.customVolume.posts = parseInt(nextArg, 10);
        i++;
        break;

      case '--collections':
        config.volume = 'custom';
        config.customVolume = config.customVolume || { pages: 50, posts: 400, collectionItems: 50, mediaFiles: 20 };
        config.customVolume.collectionItems = parseInt(nextArg, 10);
        i++;
        break;

      case '--media':
        config.volume = 'custom';
        config.customVolume = config.customVolume || { pages: 50, posts: 400, collectionItems: 50, mediaFiles: 20 };
        config.customVolume.mediaFiles = parseInt(nextArg, 10);
        i++;
        break;

      case '--only':
        config.phases = nextArg.split(',') as TestPhase[];
        i++;
        break;

      case '--no-cleanup':
        config.cleanup = false;
        break;

      case '--tenant-id':
        config.existingTenantId = nextArg;
        i++;
        break;

      case '--verbose':
        config.verbose = true;
        break;

      case '--report':
        config.reportFormat = nextArg as 'json' | 'text';
        i++;
        break;

      case '--timeout':
        config.timeout = parseInt(nextArg, 10);
        i++;
        break;

      case '--parallelism':
        config.parallelism = parseInt(nextArg, 10);
        i++;
        break;

      case '--api-url':
        config.apiBaseUrl = nextArg;
        i++;
        break;

      case '--admin-url':
        config.adminBaseUrl = nextArg;
        i++;
        break;
    }
  }

  return config;
}

export function mergeConfig(
  base: IntegrationTestConfig,
  overrides: Partial<IntegrationTestConfig>
): IntegrationTestConfig {
  return {
    ...base,
    ...overrides,
    customVolume: overrides.customVolume || base.customVolume,
    phases: overrides.phases || base.phases,
  };
}
