// Transport behaviour of src/api.ts against a mocked fetch.

type Api = typeof import('../src/api');

function loadApi(url: string | undefined): Api {
  if (url === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = url;
  let api!: Api;
  jest.isolateModules(() => {
    api = require('../src/api');
  });
  return api;
}

function respond(status: number, body: unknown) {
  return Promise.resolve({
    status,
    ok: status >= 200 && status < 300,
    text: () => Promise.resolve(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)),
  } as Response);
}

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

it('posts JSON with the bearer token to the configured base URL', async () => {
  const api = loadApi('https://attendance.example.com/');
  fetchMock.mockReturnValue(respond(200, { result: 'accepted', message: 'Checked in at Head Office, 07:02' }));

  const result = await api.postPunch('tok', {
    action: 'in',
    deviceId: 'dev',
    deviceTime: '2026-12-10T04:00:00.000Z',
    appVersion: '0.1.0',
  });

  expect(result.message).toBe('Checked in at Head Office, 07:02');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://attendance.example.com/punches');
  expect(init.method).toBe('POST');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  expect(JSON.parse(init.body as string)).toMatchObject({ action: 'in', deviceId: 'dev' });
});

it('turns a thrown fetch into a NetworkError', async () => {
  const api = loadApi('http://192.168.1.10:3000');
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  const error = await api.getMe('tok').catch((e: unknown) => e);
  expect(api.isNetworkError(error)).toBe(true);
});

it('treats gateway errors as the server being unreachable', async () => {
  const api = loadApi('http://192.168.1.10:3000');
  fetchMock.mockReturnValue(respond(503, '<html>down</html>'));
  const error = await api.getMe('tok').catch((e: unknown) => e);
  expect(api.isNetworkError(error)).toBe(true);
});

it('exposes the server error code and message, e.g. 409 on device registration', async () => {
  const api = loadApi('http://192.168.1.10:3000');
  fetchMock.mockReturnValue(
    respond(409, { error: 'device_already_registered', message: 'Another phone is registered. Ask HR to reset it.' }),
  );
  const error = await api.registerDevice('tok', 'dev').catch((e: unknown) => e);
  expect(api.isApiError(error)).toBe(true);
  expect(error).toMatchObject({ status: 409, code: 'device_already_registered' });
  expect(api.describeError(error)).toBe('Another phone is registered. Ask HR to reset it.');
});

it('calls the unauthorized handler on 401 for signed-in requests only', async () => {
  const api = loadApi('http://192.168.1.10:3000');
  const handler = jest.fn();
  api.setUnauthorizedHandler(handler);
  fetchMock.mockReturnValue(respond(401, { error: 'invalid_login' }));

  await api.login('E001', '1234').catch(() => undefined);
  expect(handler).not.toHaveBeenCalled();

  await api.getMe('expired').catch(() => undefined);
  expect(handler).toHaveBeenCalledTimes(1);
});

it('refuses to call anything when no server address is configured', async () => {
  const api = loadApi(undefined);
  await expect(api.getMe('tok')).rejects.toMatchObject({ kind: 'config' });
  expect(fetchMock).not.toHaveBeenCalled();
});
