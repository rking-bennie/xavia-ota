import { GCSStorage } from '../apiUtils/storage/GCSStorage';

type FakeObject = { name: string; metadata: Record<string, string> };

let objects: FakeObject[] = [];

const makeObject = (name: string): FakeObject => ({
  name,
  metadata: {
    updated: '2024-03-20T00:00:00Z',
    timeCreated: '2024-03-20T00:00:00Z',
    size: '1000',
    contentType: 'application/zip',
  },
});

// Mirrors GCS semantics: getFiles filters by raw string prefix, and a delimiter
// hides objects below the next delimiter after the prefix.
const getFiles = jest.fn(async ({ prefix = '', delimiter, maxResults }: any) => {
  let matches = objects.filter((o) => o.name.startsWith(prefix));
  if (delimiter) {
    matches = matches.filter((o) => !o.name.slice(prefix.length).includes(delimiter));
  }
  return [maxResults ? matches.slice(0, maxResults) : matches];
});

const fileExistsOnBucket = jest.fn(async (name: string) => [objects.some((o) => o.name === name)]);

jest.mock('@google-cloud/storage', () => ({
  Storage: jest.fn().mockImplementation(() => ({
    bucket: () => ({
      getFiles: (opts: any) => getFiles(opts),
      file: (name: string) => ({ exists: () => fileExistsOnBucket(name) }),
    }),
  })),
}));

describe('GCSStorage version directories', () => {
  let storage: GCSStorage;

  beforeEach(() => {
    process.env.GCP_BUCKET_NAME = 'bucket';
    jest.clearAllMocks();
    objects = [
      makeObject('updates/4.0.12/20240101000000.zip'),
      makeObject('updates/4.0.12/20240102000000.zip'),
      makeObject('updates/4.0.1/20240103000000.zip'),
      makeObject('updates/4.1.10/20240104000000.zip'),
    ];
    storage = new GCSStorage();
  });

  describe('listFiles', () => {
    it('returns only the files of the requested version', async () => {
      const files = await storage.listFiles('updates/4.0.1');
      expect(files.map((f) => f.name)).toEqual(['20240103000000.zip']);
    });

    it('returns nothing for a version that is only a prefix of other versions', async () => {
      expect(await storage.listFiles('updates/4.1.1')).toEqual([]);
    });

    it('still lists a version whose directory is given with a trailing slash', async () => {
      const files = await storage.listFiles('updates/4.0.12/');
      expect(files.map((f) => f.name)).toEqual(['20240101000000.zip', '20240102000000.zip']);
    });

    it('ignores the zero-byte directory placeholder object', async () => {
      objects.push(makeObject('updates/4.0.1/'));
      const files = await storage.listFiles('updates/4.0.1');
      expect(files.map((f) => f.name)).toEqual(['20240103000000.zip']);
    });
  });

  describe('fileExists', () => {
    it('is true for a version directory with releases', async () => {
      expect(await storage.fileExists('updates/4.0.12')).toBe(true);
      expect(await storage.fileExists('updates/4.0.1')).toBe(true);
    });

    it('is false for a version that is only a prefix of other versions', async () => {
      expect(await storage.fileExists('updates/4.1.1')).toBe(false);
      expect(await storage.fileExists('updates/4.0')).toBe(false);
    });

    it('is false for a version with no releases', async () => {
      expect(await storage.fileExists('updates/9.9.9')).toBe(false);
    });

    it('is true for an exact file path', async () => {
      expect(await storage.fileExists('updates/4.0.1/20240103000000.zip')).toBe(true);
      expect(await storage.fileExists('updates/4.0.1/20240103000000')).toBe(false);
    });
  });
});
