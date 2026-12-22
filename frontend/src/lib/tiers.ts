import type { TierCode } from '../api/types';

export const TIER_NAMES: Record<TierCode, string> = {
  VIP: 'VIP',
  FRONT_ROW: 'Front Row',
  GA: 'General Admission',
};

export const TIER_DESCRIPTIONS: Record<TierCode, string> = {
  VIP: 'Best seats in the house, assigned seat number.',
  FRONT_ROW: 'Right at the stage, assigned seat number.',
  GA: 'Standing area, no assigned seat.',
};
