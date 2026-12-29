jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import {
  normalizeGroups, normalizeLeaderboard, normalizeMessages, normalizePrivacy, normalizeUsers,
} from '../communityApi';
import { classifyError } from '../../../lib/apiResult';
import { ApiError } from '../../../lib/api';

describe('communityApi normalize', () => {
  it('normalizes users/groups/messages/leaderboard/privacy', () => {
    expect(normalizeUsers({ friends: [{ id: 'u1', displayName: 'Sara', cefrLevel: 'A2' }, { name: 'no id' }] }))
      .toEqual([{ id: 'u1', displayName: 'Sara', email: undefined, level: 'A2', xp: undefined }]);
    expect(normalizeGroups([{ id: 'g1', name: 'A1 Starters', members: 3, isMember: true }])[0])
      .toMatchObject({ memberCount: 3, joined: true });
    const messages = normalizeMessages(
      { messages: [{ id: 'm1', body: 'hi', senderId: 'me' }, { body: '' }] }, 'me');
    expect(messages).toHaveLength(1);
    expect(messages[0].mine).toBe(true);
    expect(normalizeLeaderboard([{ userId: 'u2', displayName: 'Ali', xp: 50 }])[0])
      .toMatchObject({ rank: 1, xp: 50 });
    expect(normalizePrivacy({ privacy: { showOnLeaderboard: true } }))
      .toMatchObject({ showOnLeaderboard: true, profileVisibility: 'friends' });
  });

  it('classifies 404/503 as notConfigured, 401 needsAuth, network offline', () => {
    expect(classifyError(new ApiError('http', 'nf', 404)).reason).toBe('notConfigured');
    expect(classifyError(new ApiError('http', 'unavail', 503)).reason).toBe('notConfigured');
    expect(classifyError(new ApiError('http', 'unauth', 401)).reason).toBe('needsAuth');
    expect(classifyError(new ApiError('network', 'down')).reason).toBe('offline');
    expect(classifyError(new ApiError('http', 'boom', 500)).reason).toBe('error');
  });
});
