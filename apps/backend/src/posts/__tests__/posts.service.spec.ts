import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PostsService } from '../posts.service.js';

function makePostRow(overrides: any = {}) {
  return {
    id: 'post-1',
    authorId: 'author-1',
    content: 'hello',
    visibility: 'PUBLIC',
    likeCount: 2,
    commentCount: 1,
    createdAt: new Date('2026-12-15T00:00:00Z'),
    updatedAt: new Date('2026-12-15T00:00:00Z'),
    deletedAt: null,
    author: {
      id: 'author-1',
      profile: {
        username: 'alice',
        displayName: 'Alice',
        avatarMediaId: null,
        profileVisibility: 'PUBLIC',
        avatarMedia: null,
      },
    },
    mediaItems: [],
    _count: { likes: 2, comments: 1 },
    ...overrides,
  };
}

function makeMediaRow(overrides: any = {}) {
  return {
    id: 'media-1',
    ownerId: 'author-1',
    key: 'users/author-1/image/x.jpg',
    category: 'IMAGE',
    mimeType: 'image/jpeg',
    status: 'READY',
    visibility: 'PUBLIC',
    ...overrides,
  };
}

function makePrisma() {
  return {
    post: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(makePostRow()),
      create: vi.fn().mockResolvedValue(makePostRow()),
      update: vi.fn().mockResolvedValue(makePostRow()),
    },
    media: { findMany: vi.fn().mockResolvedValue([]) },
    connection: { findMany: vi.fn().mockResolvedValue([]) },
    like: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'like-1' }),
      delete: vi.fn().mockResolvedValue({ id: 'like-1' }),
    },
    comment: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: 'comment-1',
        postId: 'post-1',
        authorId: 'commenter-1',
        content: 'nice',
        createdAt: new Date(),
        updatedAt: new Date(),
        author: {
          id: 'commenter-1',
          profile: {
            username: 'bob',
            displayName: 'Bob',
            avatarMediaId: null,
            profileVisibility: 'PUBLIC',
            avatarMedia: null,
          },
        },
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    $transaction: vi.fn(async (cb: any) => cb(txPrisma)),
  } as any;
}

const txPrisma = {
  post: {
    update: vi.fn().mockResolvedValue(makePostRow({ content: 'edited' })),
    findUnique: vi.fn().mockResolvedValue(makePostRow({ content: 'edited' })),
  },
  postMedia: {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
  },
} as any;

function makeStorage() {
  return {
    isConfigured: vi.fn().mockReturnValue(true),
    createPresignedGetUrl: vi.fn().mockResolvedValue('https://signed.example/get'),
  } as any;
}

describe('PostsService', () => {
  let prisma: any;
  let storage: any;
  let service: PostsService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrisma();
    storage = makeStorage();
    service = new PostsService(prisma, storage);
    txPrisma.post.update.mockResolvedValue(makePostRow({ content: 'edited' }));
    txPrisma.post.findUnique.mockResolvedValue(makePostRow({ content: 'edited' }));
  });

  describe('getFeed', () => {
    it('guest feed only requests PUBLIC posts and does not look up friendships', async () => {
      prisma.post.findMany.mockResolvedValue([makePostRow()]);
      const result = await service.getFeed(null, { limit: 20 });

      expect(prisma.connection.findMany).not.toHaveBeenCalled();
      const where = prisma.post.findMany.mock.calls[0][0].where;
      expect(where.OR).toEqual([{ visibility: 'PUBLIC' }]);
      expect(result.posts).toHaveLength(1);
      expect(result.posts[0].author.username).toBe('alice');
      expect(result.posts[0].likedByMe).toBe(false);
      expect(result.nextCursor).toBeNull();
    });

    it('signed-in feed includes own posts and FRIENDS posts from accepted friends', async () => {
      prisma.connection.findMany.mockResolvedValue([
        { requesterId: 'me-1', addresseeId: 'friend-9' },
      ]);
      prisma.post.findMany.mockResolvedValue([]);
      await service.getFeed('me-1', { limit: 10 });

      const where = prisma.post.findMany.mock.calls[0][0].where;
      expect(where.OR).toContainEqual({ authorId: 'me-1' });
      expect(where.OR).toContainEqual({
        visibility: 'FRIENDS',
        authorId: { in: ['friend-9'] },
      });
    });

    it('returns nextCursor when more rows exist than the page limit', async () => {
      prisma.post.findMany.mockResolvedValue([
        makePostRow({ id: 'post-a' }),
        makePostRow({ id: 'post-b' }),
      ]);
      const result = await service.getFeed(null, { limit: 1 });
      expect(result.posts).toHaveLength(1);
      expect(result.nextCursor).toBe('post-a');
    });

    it('rejects an unknown cursor', async () => {
      prisma.post.findUnique.mockResolvedValue(null);
      await expect(service.getFeed(null, { cursor: 'missing' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('marks likedByMe from the viewer like rows', async () => {
      prisma.post.findMany.mockResolvedValue([makePostRow()]);
      prisma.like.findMany.mockResolvedValue([{ postId: 'post-1' }]);
      const result = await service.getFeed('me-1', {});
      expect(result.posts[0].likedByMe).toBe(true);
    });
  });

  describe('createPost', () => {
    it('rejects a post with neither text nor media', async () => {
      await expect(service.createPost('author-1', {})).rejects.toThrow(BadRequestException);
      await expect(service.createPost('author-1', { content: '   ' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('creates a text-only PUBLIC post by default and trims content', async () => {
      await service.createPost('author-1', { content: '  hello world  ' });
      const data = prisma.post.create.mock.calls[0][0].data;
      expect(data.content).toBe('hello world');
      expect(data.visibility).toBe('PUBLIC');
      expect(data.authorId).toBe('author-1');
    });

    it('rejects attaching media owned by someone else', async () => {
      prisma.media.findMany.mockResolvedValue([makeMediaRow({ ownerId: 'someone-else' })]);
      await expect(
        service.createPost('author-1', { mediaIds: ['media-1'] }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects PRIVATE media on a PUBLIC post', async () => {
      prisma.media.findMany.mockResolvedValue([makeMediaRow({ visibility: 'PRIVATE' })]);
      await expect(
        service.createPost('author-1', { content: 'x', mediaIds: ['media-1'] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects non-READY media attachments', async () => {
      prisma.media.findMany.mockResolvedValue([makeMediaRow({ status: 'PENDING_UPLOAD' })]);
      await expect(
        service.createPost('author-1', { mediaIds: ['media-1'] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('attaches PUBLIC media to a PUBLIC post in order', async () => {
      prisma.media.findMany.mockResolvedValue([makeMediaRow()]);
      await service.createPost('author-1', { mediaIds: ['media-1'] });
      const data = prisma.post.create.mock.calls[0][0].data;
      expect(data.mediaItems.create).toEqual([{ mediaId: 'media-1', sortOrder: 0 }]);
    });
  });

  describe('updatePost / deletePost', () => {
    it('forbids editing a post owned by someone else', async () => {
      await expect(
        service.updatePost('intruder', 'post-1', { content: 'hacked' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('edits own post content', async () => {
      const result = await service.updatePost('author-1', 'post-1', { content: 'edited' });
      expect(txPrisma.post.update).toHaveBeenCalled();
      expect(result.content).toBe('edited');
      expect(result.isOwnPost).toBe(true);
    });

    it('soft-deletes own post and forbids deleting others posts', async () => {
      const ok = await service.deletePost('author-1', 'post-1');
      expect(ok.deleted).toBe(true);
      const data = prisma.post.update.mock.calls[0][0].data;
      expect(data.deletedAt).toBeInstanceOf(Date);

      prisma.post.findUnique.mockResolvedValue(makePostRow());
      await expect(service.deletePost('intruder', 'post-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('likes', () => {
    it('creates a like and increments the count', async () => {
      prisma.like.findUnique.mockResolvedValue(null);
      prisma.post.findUnique.mockResolvedValue(makePostRow({ likeCount: 3 }));
      const result = await service.likePost('me-1', 'post-1');
      expect(prisma.like.create).toHaveBeenCalled();
      expect(result).toEqual({ postId: 'post-1', liked: true, likeCount: 3 });
    });

    it('does not duplicate an existing like (idempotent)', async () => {
      prisma.like.findUnique.mockResolvedValue({ id: 'like-1' });
      const result = await service.likePost('me-1', 'post-1');
      expect(prisma.like.create).not.toHaveBeenCalled();
      expect(result.liked).toBe(true);
      expect(result.likeCount).toBe(2);
    });

    it('unlikes and decrements only when a like exists', async () => {
      prisma.like.findUnique.mockResolvedValue({ id: 'like-1' });
      prisma.post.findUnique.mockResolvedValue(makePostRow({ likeCount: 1 }));
      const result = await service.unlikePost('me-1', 'post-1');
      expect(prisma.like.delete).toHaveBeenCalled();
      expect(result).toEqual({ postId: 'post-1', liked: false, likeCount: 1 });

      vi.clearAllMocks();
      prisma.like.findUnique.mockResolvedValue(null);
      prisma.post.findUnique.mockResolvedValue(makePostRow());
      const again = await service.unlikePost('me-1', 'post-1');
      expect(prisma.like.delete).not.toHaveBeenCalled();
      expect(again.liked).toBe(false);
    });

    it('hides PRIVATE posts of strangers from like (404, no existence leak)', async () => {
      prisma.post.findUnique.mockResolvedValue(
        makePostRow({ visibility: 'PRIVATE', authorId: 'author-1' }),
      );
      await expect(service.likePost('stranger', 'post-1')).rejects.toThrow(NotFoundException);
      expect(prisma.like.create).not.toHaveBeenCalled();
    });
  });

  describe('comments', () => {
    it('creates a comment and increments commentCount', async () => {
      const result = await service.createComment('commenter-1', 'post-1', { content: ' nice ' });
      expect(result.content).toBe('nice');
      expect(result.author.username).toBe('bob');
      const updateData = prisma.post.update.mock.calls[0][0].data;
      expect(updateData.commentCount).toEqual({ increment: 1 });
    });

    it('rejects blank comments', async () => {
      await expect(service.createComment('me-1', 'post-1', { content: '   ' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('allows the comment author to delete their comment', async () => {
      prisma.comment.findUnique.mockResolvedValue({
        id: 'comment-1',
        postId: 'post-1',
        authorId: 'commenter-1',
        deletedAt: null,
        post: { authorId: 'author-1', deletedAt: null },
      });
      const result = await service.deleteComment('commenter-1', 'post-1', 'comment-1');
      expect(result.deleted).toBe(true);
      expect(prisma.post.update.mock.calls[0][0].data.commentCount).toEqual({ decrement: 1 });
    });

    it('allows the post author to moderate comments on their post', async () => {
      prisma.comment.findUnique.mockResolvedValue({
        id: 'comment-1',
        postId: 'post-1',
        authorId: 'commenter-1',
        deletedAt: null,
        post: { authorId: 'author-1', deletedAt: null },
      });
      const result = await service.deleteComment('author-1', 'post-1', 'comment-1');
      expect(result.deleted).toBe(true);
    });

    it('forbids unrelated users from deleting comments', async () => {
      prisma.comment.findUnique.mockResolvedValue({
        id: 'comment-1',
        postId: 'post-1',
        authorId: 'commenter-1',
        deletedAt: null,
        post: { authorId: 'author-1', deletedAt: null },
      });
      await expect(service.deleteComment('stranger', 'post-1', 'comment-1')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.comment.update).not.toHaveBeenCalled();
    });
  });

  describe('Phase 6 blocking', () => {
    it('feed excludes posts from hidden (blocked) authors', async () => {
      const blocksService: any = {
        getHiddenUserIds: vi.fn(async () => ['author-2']),
        isBlockedBetween: vi.fn(async () => false),
      };
      const blockedService = new PostsService(prisma, storage, blocksService);
      prisma.post.findMany.mockResolvedValue([]);
      await blockedService.getFeed('viewer-1', { limit: 20 });
      const where = prisma.post.findMany.mock.calls[0][0].where;
      expect(where.authorId).toEqual({ notIn: ['author-2'] });
    });

    it('guest feed applies no block filtering', async () => {
      const blocksService: any = {
        getHiddenUserIds: vi.fn(async () => ['author-2']),
        isBlockedBetween: vi.fn(async () => false),
      };
      const blockedService = new PostsService(prisma, storage, blocksService);
      prisma.post.findMany.mockResolvedValue([]);
      await blockedService.getFeed(null, { limit: 20 });
      const where = prisma.post.findMany.mock.calls[0][0].where;
      expect(where.authorId).toBeUndefined();
      expect(blocksService.getHiddenUserIds).not.toHaveBeenCalled();
    });

    it('hides posts from blocked authors (404 on detail and like)', async () => {
      const blocksService: any = {
        getHiddenUserIds: vi.fn(async () => []),
        isBlockedBetween: vi.fn(async () => true),
      };
      const blockedService = new PostsService(prisma, storage, blocksService);
      await expect(blockedService.getPostById('viewer-1', 'post-1')).rejects.toBeInstanceOf(NotFoundException);
      await expect(blockedService.likePost('viewer-1', 'post-1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
