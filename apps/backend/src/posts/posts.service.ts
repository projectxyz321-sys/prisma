import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PostVisibility } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { StorageService } from '../media/storage.service.js';
import {
  CreateCommentDto,
  CreatePostDto,
  PaginationQueryDto,
  UpdatePostDto,
} from './dto/post.dto.js';
import { BlocksService } from '../moderation/blocks.service.js';

export const POST_CONTENT_MAX_LENGTH = 2000;
export const COMMENT_CONTENT_MAX_LENGTH = 500;
export const POST_MEDIA_MAX_COUNT = 10;
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;
const PRESIGNED_GET_TTL_SECONDS = 900;

const AUTHOR_SELECT = {
  author: {
    select: {
      id: true,
      profile: {
        select: {
          username: true,
          displayName: true,
          avatarMediaId: true,
          profileVisibility: true,
          avatarMedia: { select: { key: true, status: true } },
        },
      },
    },
  },
} as const;

const POST_INCLUDE = {
  ...AUTHOR_SELECT,
  mediaItems: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      media: {
        select: {
          id: true,
          key: true,
          mimeType: true,
          status: true,
          visibility: true,
          category: true,
          ownerId: true,
        },
      },
    },
  },
  _count: {
    select: {
      likes: true,
      comments: { where: { deletedAt: null } },
    },
  },
} as const;

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly blocksService?: BlocksService,
  ) {}

  async getFeed(viewerId: string | null, query: PaginationQueryDto) {
    const limit = this.normalizeLimit(query.limit);
    const friendIds = viewerId ? await this.getAcceptedFriendIds(viewerId) : new Set<string>();
    const hiddenIds =
      viewerId && this.blocksService ? await this.blocksService.getHiddenUserIds(viewerId) : [];

    const orConditions: any[] = [{ visibility: PostVisibility.PUBLIC }];
    if (viewerId) {
      orConditions.push({ authorId: viewerId });
      if (friendIds.size > 0) {
        orConditions.push({
          visibility: PostVisibility.FRIENDS,
          authorId: { in: [...friendIds] },
        });
      }
    }

    if (query.cursor) {
      const cursorPost = await this.prisma.post.findUnique({
        where: { id: query.cursor },
        select: { id: true },
      });
      if (!cursorPost) {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    const posts = await this.prisma.post.findMany({
      where: {
        deletedAt: null,
        OR: orConditions,
        // Phase 6: never surface content from blocked relationships.
        ...(viewerId && hiddenIds.length > 0 ? { authorId: { notIn: hiddenIds } } : {}),
      },
      include: POST_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = posts.length > limit;
    const page = hasMore ? posts.slice(0, limit) : posts;
    const likedIds = await this.getLikedPostIds(viewerId, page.map((p: any) => p.id));
    const urlCache = new Map<string, string | null>();

    const shaped = await Promise.all(
      page.map((post: any) => this.toPostView(post, viewerId, friendIds, likedIds, urlCache)),
    );

    return {
      posts: shaped,
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  async getPostById(viewerId: string | null, postId: string) {
    const { post, friendIds } = await this.findViewablePostOrThrow(viewerId, postId);
    const likedIds = await this.getLikedPostIds(viewerId, [post.id]);
    return this.toPostView(post, viewerId, friendIds, likedIds, new Map());
  }

  async createPost(authorId: string, dto: CreatePostDto) {
    const content = dto.content?.trim() ? dto.content.trim() : null;
    const visibility = dto.visibility ?? PostVisibility.PUBLIC;
    const mediaIds = this.dedupe(dto.mediaIds ?? []);

    if (!content && mediaIds.length === 0) {
      throw new BadRequestException('A post must contain text or at least one image.');
    }
    if (content && content.length > POST_CONTENT_MAX_LENGTH) {
      throw new BadRequestException(
        `Post content must be at most ${POST_CONTENT_MAX_LENGTH} characters.`,
      );
    }

    const mediaRows = await this.validateAttachableMedia(authorId, mediaIds, visibility);

    const created = await this.prisma.post.create({
      data: {
        authorId,
        content,
        visibility,
        mediaItems: {
          create: mediaRows.map((media, index) => ({
            mediaId: media.id,
            sortOrder: index,
          })),
        },
      },
      include: POST_INCLUDE,
    });

    const friendIds = await this.getAcceptedFriendIds(authorId);
    return this.toPostView(created, authorId, friendIds, new Set(), new Map());
  }

  async updatePost(authorId: string, postId: string, dto: UpdatePostDto) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: POST_INCLUDE,
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    if (post.authorId !== authorId) {
      throw new ForbiddenException('You can only edit your own posts.');
    }

    const content =
      dto.content !== undefined ? (dto.content.trim() ? dto.content.trim() : null) : post.content;
    if (content && content.length > POST_CONTENT_MAX_LENGTH) {
      throw new BadRequestException(
        `Post content must be at most ${POST_CONTENT_MAX_LENGTH} characters.`,
      );
    }
    const visibility = dto.visibility ?? post.visibility;

    let mediaRows: any[] | undefined;
    if (dto.mediaIds !== undefined) {
      mediaRows = await this.validateAttachableMedia(
        authorId,
        this.dedupe(dto.mediaIds),
        visibility,
      );
    } else {
      // Re-validate the existing attachments against a possible visibility change.
      const existingIds = (post.mediaItems ?? [])
        .map((item: any) => item.media)
        .filter((media: any) => media && media.status === 'READY')
        .map((media: any) => media.id);
      await this.validateAttachableMedia(authorId, existingIds, visibility);
    }

    if (!content && (mediaRows ? mediaRows.length === 0 : (post.mediaItems ?? []).filter((i: any) => i.media?.status === 'READY').length === 0)) {
      throw new BadRequestException('A post must contain text or at least one image.');
    }

    const updated = await this.prisma.$transaction(async (tx: any) => {
      const result = await tx.post.update({
        where: { id: postId },
        data: { content, visibility },
        include: POST_INCLUDE,
      });
      if (mediaRows) {
        await tx.postMedia.deleteMany({ where: { postId } });
        if (mediaRows.length > 0) {
          await tx.postMedia.createMany({
            data: mediaRows.map((media, index) => ({
              postId,
              mediaId: media.id,
              sortOrder: index,
            })),
          });
        }
        return tx.post.findUnique({ where: { id: postId }, include: POST_INCLUDE });
      }
      return result;
    });

    const friendIds = await this.getAcceptedFriendIds(authorId);
    const likedIds = await this.getLikedPostIds(authorId, [updated.id]);
    return this.toPostView(updated, authorId, friendIds, likedIds, new Map());
  }

  async deletePost(authorId: string, postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, deletedAt: true },
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    if (post.authorId !== authorId) {
      throw new ForbiddenException('You can only delete your own posts.');
    }
    await this.prisma.post.update({
      where: { id: postId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true, postId };
  }

  async likePost(userId: string, postId: string) {
    const { post } = await this.findViewablePostOrThrow(userId, postId);
    const existing = await this.prisma.like.findUnique({
      where: { userId_postId: { userId, postId } },
      select: { id: true },
    });
    if (!existing) {
      try {
        await this.prisma.like.create({ data: { userId, postId } });
        await this.prisma.post.update({
          where: { id: postId },
          data: { likeCount: { increment: 1 } },
        });
      } catch (error: any) {
        if (error?.code !== 'P2002') throw error;
        // Concurrent duplicate like: the unique constraint kept the count accurate.
      }
    }
    const fresh = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { likeCount: true },
    });
    return { postId, liked: true, likeCount: fresh?.likeCount ?? post.likeCount };
  }

  async unlikePost(userId: string, postId: string) {
    const { post } = await this.findViewablePostOrThrow(userId, postId);
    const existing = await this.prisma.like.findUnique({
      where: { userId_postId: { userId, postId } },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.like.delete({ where: { userId_postId: { userId, postId } } });
      await this.prisma.post.update({
        where: { id: postId },
        data: { likeCount: { decrement: 1 } },
      });
    }
    const fresh = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { likeCount: true },
    });
    return { postId, liked: false, likeCount: Math.max(fresh?.likeCount ?? post.likeCount, 0) };
  }

  async listComments(viewerId: string | null, postId: string, query: PaginationQueryDto) {
    const { friendIds } = await this.findViewablePostOrThrow(viewerId, postId);
    const limit = this.normalizeLimit(query.limit);

    if (query.cursor) {
      const cursorComment = await this.prisma.comment.findUnique({
        where: { id: query.cursor },
        select: { id: true },
      });
      if (!cursorComment) {
        throw new BadRequestException('Invalid pagination cursor.');
      }
    }

    const hiddenIds =
      viewerId && this.blocksService ? await this.blocksService.getHiddenUserIds(viewerId) : [];
    const comments = await this.prisma.comment.findMany({
      where: {
        postId,
        deletedAt: null,
        ...(hiddenIds.length > 0 ? { authorId: { notIn: hiddenIds } } : {}),
      },
      include: AUTHOR_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = comments.length > limit;
    const page = hasMore ? comments.slice(0, limit) : comments;
    const urlCache = new Map<string, string | null>();
    const shaped = await Promise.all(
      page.map((comment: any) => this.toCommentView(comment, viewerId, friendIds, urlCache)),
    );

    return {
      comments: shaped,
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  async createComment(userId: string, postId: string, dto: CreateCommentDto) {
    const { friendIds } = await this.findViewablePostOrThrow(userId, postId);
    const content = dto.content?.trim() ?? '';
    if (!content) {
      throw new BadRequestException('Comment content must not be empty.');
    }
    if (content.length > COMMENT_CONTENT_MAX_LENGTH) {
      throw new BadRequestException(
        `Comment content must be at most ${COMMENT_CONTENT_MAX_LENGTH} characters.`,
      );
    }

    const created = await this.prisma.comment.create({
      data: { postId, authorId: userId, content },
      include: AUTHOR_SELECT,
    });
    await this.prisma.post.update({
      where: { id: postId },
      data: { commentCount: { increment: 1 } },
    });
    return this.toCommentView(created, userId, friendIds, new Map());
  }

  async deleteComment(userId: string, postId: string, commentId: string) {
    const comment = await this.prisma.comment.findUnique({
      where: { id: commentId },
      include: { post: { select: { authorId: true, deletedAt: true } } },
    });
    if (!comment || comment.deletedAt || comment.postId !== postId || comment.post.deletedAt) {
      throw new NotFoundException('Comment not found.');
    }
    if (userId !== comment.authorId && userId !== comment.post.authorId) {
      throw new ForbiddenException('You can only delete your own comments or comments on your posts.');
    }

    await this.prisma.comment.update({
      where: { id: commentId },
      data: { deletedAt: new Date() },
    });
    await this.prisma.post.update({
      where: { id: postId },
      data: { commentCount: { decrement: 1 } },
    });
    return { deleted: true, commentId };
  }

  private async findViewablePostOrThrow(viewerId: string | null, postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: POST_INCLUDE,
    });
    if (!post || post.deletedAt) {
      throw new NotFoundException('Post not found.');
    }
    // Phase 6: blocked relationships cannot view/interact with the post
    // (covers detail, like, and comment creation uniformly).
    if (
      viewerId &&
      viewerId !== post.authorId &&
      this.blocksService &&
      (await this.blocksService.isBlockedBetween(viewerId, post.authorId))
    ) {
      throw new NotFoundException('Post not found.');
    }
    const friendIds = viewerId ? await this.getAcceptedFriendIds(viewerId) : new Set<string>();
    if (!this.canViewPost(post, viewerId, friendIds)) {
      // Do not leak the existence of posts the viewer cannot see.
      throw new NotFoundException('Post not found.');
    }
    return { post, friendIds };
  }

  private canViewPost(post: any, viewerId: string | null, friendIds: Set<string>): boolean {
    if (post.visibility === PostVisibility.PUBLIC) return true;
    if (!viewerId) return false;
    if (post.authorId === viewerId) return true;
    if (post.visibility === PostVisibility.FRIENDS) return friendIds.has(post.authorId);
    return false;
  }

  private async validateAttachableMedia(
    authorId: string,
    mediaIds: string[],
    postVisibility: PostVisibility,
  ): Promise<any[]> {
    if (mediaIds.length > POST_MEDIA_MAX_COUNT) {
      throw new BadRequestException(`A post can attach at most ${POST_MEDIA_MAX_COUNT} images.`);
    }
    if (mediaIds.length === 0) return [];

    const rows = await this.prisma.media.findMany({
      where: { id: { in: mediaIds } },
    });
    const byId = new Map<string, any>(rows.map((row: any) => [row.id, row]));

    return mediaIds.map((mediaId) => {
      const media = byId.get(mediaId);
      if (!media) {
        throw new BadRequestException('Attached media not found.');
      }
      if (media.ownerId !== authorId) {
        throw new ForbiddenException('Attached media does not belong to you.');
      }
      if (media.status !== 'READY') {
        throw new BadRequestException('Attached media is not ready yet.');
      }
      if (media.category !== 'IMAGE') {
        throw new BadRequestException('Only image media can be attached to posts.');
      }
      if (!this.mediaVisibilityCompatible(media.visibility, postVisibility)) {
        throw new BadRequestException(
          'Attached media visibility is more private than the post visibility.',
        );
      }
      return media;
    });
  }

  private mediaVisibilityCompatible(
    mediaVisibility: string,
    postVisibility: PostVisibility,
  ): boolean {
    if (mediaVisibility === 'PUBLIC') return true;
    if (mediaVisibility === 'FRIENDS') return postVisibility !== PostVisibility.PUBLIC;
    return postVisibility === PostVisibility.PRIVATE;
  }

  private async getAcceptedFriendIds(userId: string): Promise<Set<string>> {
    const connections = await this.prisma.connection.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: userId }, { addresseeId: userId }],
      },
      select: { requesterId: true, addresseeId: true },
    });
    const ids = new Set<string>();
    for (const conn of connections) {
      ids.add(conn.requesterId === userId ? conn.addresseeId : conn.requesterId);
    }
    return ids;
  }

  private async getLikedPostIds(viewerId: string | null, postIds: string[]): Promise<Set<string>> {
    if (!viewerId || postIds.length === 0) return new Set();
    const likes = await this.prisma.like.findMany({
      where: { userId: viewerId, postId: { in: postIds } },
      select: { postId: true },
    });
    return new Set(likes.map((like: any) => like.postId));
  }

  private async toPostView(
    post: any,
    viewerId: string | null,
    friendIds: Set<string>,
    likedIds: Set<string>,
    urlCache: Map<string, string | null>,
  ) {
    const author = await this.toAuthorView(post.author, post.authorId, viewerId, friendIds, urlCache);
    const media = await Promise.all(
      (post.mediaItems ?? [])
        .filter((item: any) => item.media && item.media.status === 'READY')
        .map(async (item: any) => ({
          id: item.id,
          mediaId: item.media.id,
          mimeType: item.media.mimeType,
          url: this.canPresignMedia(item.media, viewerId, friendIds)
            ? await this.presign(item.media.id, item.media.key, urlCache)
            : null,
        })),
    );

    return {
      id: post.id,
      content: post.content,
      visibility: post.visibility,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      author,
      media,
      likeCount: post.likeCount ?? 0,
      commentCount: post.commentCount ?? 0,
      likedByMe: likedIds.has(post.id),
      isOwnPost: viewerId !== null && viewerId === post.authorId,
    };
  }

  private async toCommentView(
    comment: any,
    viewerId: string | null,
    friendIds: Set<string>,
    urlCache: Map<string, string | null>,
  ) {
    const author = await this.toAuthorView(comment.author, comment.authorId, viewerId, friendIds, urlCache);
    return {
      id: comment.id,
      postId: comment.postId,
      content: comment.content,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
      author,
      isOwnComment: viewerId !== null && viewerId === comment.authorId,
    };
  }

  private async toAuthorView(
    author: any,
    authorId: string,
    viewerId: string | null,
    friendIds: Set<string>,
    urlCache: Map<string, string | null>,
  ) {
    const profile = author?.profile ?? null;
    let avatarUrl: string | null = null;
    const avatarMedia = profile?.avatarMedia;
    if (
      profile?.avatarMediaId &&
      avatarMedia?.status === 'READY' &&
      this.storage.isConfigured() &&
      (authorId === viewerId ||
        profile.profileVisibility === 'PUBLIC' ||
        (profile.profileVisibility === 'FRIENDS' && friendIds.has(authorId)))
    ) {
      avatarUrl = await this.presign(profile.avatarMediaId, avatarMedia.key, urlCache);
    }
    return {
      id: authorId,
      username: profile?.username ?? null,
      displayName: profile?.displayName ?? null,
      avatarUrl,
    };
  }

  private canPresignMedia(media: any, viewerId: string | null, friendIds: Set<string>): boolean {
    if (!this.storage.isConfigured()) return false;
    if (viewerId && media.ownerId === viewerId) return true;
    if (media.visibility === 'PUBLIC') return true;
    if (media.visibility === 'FRIENDS' && viewerId && friendIds.has(media.ownerId)) return true;
    return false;
  }

  private async presign(
    mediaId: string,
    key: string,
    cache: Map<string, string | null>,
  ): Promise<string | null> {
    if (cache.has(mediaId)) return cache.get(mediaId) ?? null;
    try {
      const url = await this.storage.createPresignedGetUrl(key, PRESIGNED_GET_TTL_SECONDS);
      cache.set(mediaId, url);
      return url;
    } catch {
      cache.set(mediaId, null);
      return null;
    }
  }

  private dedupe(ids: string[]): string[] {
    return [...new Set(ids)];
  }

  private normalizeLimit(limit?: number): number {
    if (!limit || Number.isNaN(limit)) return DEFAULT_PAGE_LIMIT;
    return Math.min(Math.max(Math.floor(limit), 1), MAX_PAGE_LIMIT);
  }
}
