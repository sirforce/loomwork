/**
 * URLs of the local showcase (`pnpm showcase:local`) and paths. Every URL can be overridden with the same
 * variables as the showcase e2e suite (E2E_ADMIN_URL, E2E_COFFEE_URL, ...).
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const SCRIPTS_DIR = resolve(HERE, '..');
export const VIDEOS_DIR = resolve(SCRIPTS_DIR, '..');
export const REPO_ROOT = resolve(VIDEOS_DIR, '..', '..');
/** Raw frames and timelines (gitignored). */
export const WORK_DIR = resolve(SCRIPTS_DIR, '.work');

const url = (id, fallback) => (process.env[`E2E_${id.toUpperCase()}_URL`] ?? fallback).replace(/\/$/, '');

export const API_URL = url('api', 'http://localhost:3970');
export const ADMIN_URL = url('admin', 'http://localhost:3971');
export const SITE = {
  www: url('www', 'http://localhost:4508'),
  coffee: url('coffee', 'http://localhost:4509'),
  travel: url('travel', 'http://localhost:4502'),
  restaurant: url('restaurant', 'http://localhost:4503'),
  saas: url('saas', 'http://localhost:4504'),
  agency: url('agency', 'http://localhost:4505'),
  dj: url('dj', 'http://localhost:4506'),
  launch: url('launch', 'http://localhost:4507'),
};

/** CSS pixels of the recorded viewport; frames are captured at SCALE× (1280×720 × 1.5 = 1920×1080). */
export const VIEWPORT = { width: 1280, height: 720 };
export const SCALE = 1.5;
export const FPS = 30;

/** Loomwork brand (brand/tokens.json). */
export const BRAND = {
  night: '#14162B',
  ink: '#15172B',
  indigo: '#3B4CCA',
  indigoOnDark: '#8A97FF',
  saffron: '#E8A33D',
  saffronOnDark: '#F2B654',
  linen: '#F6F4EF',
  mutedOnDark: '#B4B8CC',
  white: '#FFFFFF',
};
