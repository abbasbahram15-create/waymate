import { isServiceError } from '../contracts';
import { AVATAR_ATTEMPTS, prepareAvatarImage } from './native';
import { AVATAR_MAX_CHARS } from './services';

interface FakeRef {
  width: number;
  height: number;
  saveAsync: jest.Mock;
}

/** Characters of base64 each attempt returns, keyed by `${width}x${height}@${compress}`; default 1000. */
const mockSizes = new Map<string, number>();
const mockSaved: string[] = [];
const mockResizes: ({ width: number | null; height: number | null } | undefined)[] = [];

function mockRef(width: number, height: number): FakeRef {
  return {
    width,
    height,
    saveAsync: jest.fn(async (options: { format: string; compress: number; base64: boolean }) => {
      const key = `${width}x${height}@${options.compress}`;
      mockSaved.push(`${key}:${options.format}:${String(options.base64)}`);
      return { uri: 'file:///cache/out.jpg', width, height, base64: 'A'.repeat(mockSizes.get(key) ?? 1000) };
    }),
  };
}

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
  ImageManipulator: {
    manipulate: (source: string | FakeRef) => {
      let size: { width: number | null; height: number | null } | undefined;
      const context = {
        resize(next: { width: number | null; height: number | null }) {
          size = next;
          return context;
        },
        async renderAsync() {
          mockResizes.push(size);
          if (typeof source === 'string') {
            const [w, h] = source.replace('file:///photo-', '').replace('.jpg', '').split('x').map(Number);
            return mockRef(w ?? 0, h ?? 0);
          }
          if (!size) return source;
          const ratio = size.width !== null ? size.width / source.width : (size.height ?? 0) / source.height;
          return mockRef(Math.round(source.width * ratio), Math.round(source.height * ratio));
        },
      };
      return context;
    },
  },
}));

beforeEach(() => {
  mockSizes.clear();
  mockSaved.length = 0;
  mockResizes.length = 0;
});

describe('prepareAvatarImage', () => {
  it('shrinks a large landscape photo to 512 px wide and sends it as a JPEG data URI', async () => {
    const uri = await prepareAvatarImage('file:///photo-4000x3000.jpg');
    expect(uri).toBe(`data:image/jpeg;base64,${'A'.repeat(1000)}`);
    expect(mockResizes).toContainEqual({ width: 512, height: null });
    expect(mockSaved).toEqual(['512x384@0.7:jpeg:true']);
  });

  it('limits a portrait photo by its height', async () => {
    await prepareAvatarImage('file:///photo-3000x4000.jpg');
    expect(mockResizes).toContainEqual({ width: null, height: 512 });
    expect(mockSaved).toEqual(['384x512@0.7:jpeg:true']);
  });

  it('never enlarges a small photo, but still re-encodes it (drops its metadata)', async () => {
    await prepareAvatarImage('file:///photo-300x200.jpg');
    expect(mockResizes.filter(Boolean)).toEqual([]);
    expect(mockSaved).toEqual(['300x200@0.7:jpeg:true']);
  });

  it('tries smaller and lower-quality versions until one fits the server limit', async () => {
    mockSizes.set('512x384@0.7', AVATAR_MAX_CHARS);
    const uri = await prepareAvatarImage('file:///photo-4000x3000.jpg');
    expect(mockSaved).toEqual(['512x384@0.7:jpeg:true', '384x288@0.6:jpeg:true']);
    expect(uri.length).toBeLessThanOrEqual(AVATAR_MAX_CHARS);
  });

  it('answers invalid_input too_big when no version fits', async () => {
    mockSizes.set('512x384@0.7', AVATAR_MAX_CHARS);
    mockSizes.set('384x288@0.6', AVATAR_MAX_CHARS);
    mockSizes.set('256x192@0.5', AVATAR_MAX_CHARS);
    const error: unknown = await prepareAvatarImage('file:///photo-4000x3000.jpg').catch((e: unknown) => e);
    expect(isServiceError(error) && error.code).toBe('invalid_input');
    expect(isServiceError(error) && error.details).toEqual({ field: 'avatarUrl', issues: ['too_big'] });
    expect(mockSaved).toHaveLength(AVATAR_ATTEMPTS.length);
  });
});
