/**
 * API client: session parsing + 401 refresh-retry-once.
 * SecureStore/NetInfo are mocked in-memory; fetch is stubbed per test.
 */
const mockStore = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockStore.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockStore.delete(key); }),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import { api, parseAuthSession, tokenStore, unwrapList } from '../api';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>();

beforeEach(async () => {
  mockStore.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await tokenStore.setSession({
    accessToken: 'old-access',
    refreshToken: 'refresh-1',
    user: { id: 'u1', email: 'a@example.com' },
  });
});

describe('parseAuthSession', () => {
  it('parses flat, nested-tokens, data-wrapped and snake_case payloads', () => {
    expect(parseAuthSession({ accessToken: 'a', refreshToken: 'r', user: { id: '1' } }))
      .toEqual({ accessToken: 'a', refreshToken: 'r', user: { id: '1' } });
    expect(parseAuthSession({ tokens: { accessToken: 'a' }, user: { id: '2' } })?.accessToken).toBe('a');
    expect(parseAuthSession({ data: { access_token: 'a', refresh_token: 'r' } }))
      .toEqual({ accessToken: 'a', refreshToken: 'r' });
  });
  it('returns null when no token is present (e.g. verify-email response)', () => {
    expect(parseAuthSession({ message: 'Verify your email' })).toBeNull();
    expect(parseAuthSession(null)).toBeNull();
  });
  it('unwrapList accepts bare arrays and envelopes', () => {
    expect(unwrapList([1, 2])).toEqual([1, 2]);
    expect(unwrapList({ data: [3] })).toEqual([3]);
    expect(unwrapList({ items: [4] })).toEqual([4]);
    expect(unwrapList({})).toEqual([]);
  });
});

describe('401 refresh retry once', () => {
  it('refreshes once and retries the original request with the new token', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'new-access', refreshToken: 'refresh-2' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    await expect(api.get('/learning/next')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toContain('/api/v1/auth/refresh');
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ refreshToken: 'refresh-1' });
    const retryHeaders = fetchMock.mock.calls[2][1]?.headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer new-access');
    expect(await tokenStore.getAccessToken()).toBe('new-access');
    // Stored user survives a refresh response that does not repeat it.
    expect((await tokenStore.getUser())?.email).toBe('a@example.com');
  });

  it('does not retry more than once when the retry also returns 401', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'new-access' }))
      .mockResolvedValueOnce(jsonResponse(401, { message: 'still no' }));
    await expect(api.get('/learning/next')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('clears the session and surfaces the original 401 when refresh fails', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(401, { message: 'refresh rejected' }));
    await expect(api.post('/dictionary/x/save')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await tokenStore.getAccessToken()).toBeNull();
    expect(await tokenStore.getUser()).toBeNull();
  });

  it('never refreshes for auth endpoints (failed login stays a plain 401)', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { message: 'bad credentials' }));
    await expect(
      api.post('/auth/login', { email: 'a@example.com', password: 'x' }, { auth: false }),
    ).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
