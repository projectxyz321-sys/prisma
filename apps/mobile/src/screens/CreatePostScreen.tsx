import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError, type PostRecord, type PostVisibility } from '../services/api';
import {
  MediaUploadCancelledError,
  pickImage,
  startMediaUpload,
  type MediaUploadHandle,
  type PickedMedia,
} from '../services/mediaUpload';
import { useAuth } from '../store/AuthContext';
import SignInPrompt from '../components/SignInPrompt';

const MAX_ATTACHMENTS = 10;
const MAX_CONTENT = 2000;

const VISIBILITY_OPTIONS: { value: PostVisibility; label: string; hint: string }[] = [
  { value: 'PUBLIC', label: 'Public', hint: 'Everyone, including guests, can see this post.' },
  { value: 'FRIENDS', label: 'Friends', hint: 'Only your accepted friends can see this post.' },
  { value: 'PRIVATE', label: 'Only me', hint: 'Only you can see this post.' },
];

type AttachmentStatus = 'uploading' | 'ready' | 'failed' | 'existing';

interface Attachment {
  key: string;
  status: AttachmentStatus;
  mediaId?: string;
  localUri?: string;
  remoteUrl?: string | null;
  picked?: PickedMedia;
  progress: number;
  error?: string;
}

export default function CreatePostScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const existingPost = (route.params?.post ?? undefined) as PostRecord | undefined;
  const isEditing = !!existingPost;

  const [content, setContent] = useState(existingPost?.content ?? '');
  const [visibility, setVisibility] = useState<PostVisibility>(existingPost?.visibility ?? 'PUBLIC');
  const [attachments, setAttachments] = useState<Attachment[]>(
    (existingPost?.media ?? []).map((item) => ({
      key: item.mediaId,
      status: 'existing' as const,
      mediaId: item.mediaId,
      remoteUrl: item.url,
      progress: 1,
    })),
  );
  const [publishing, setPublishing] = useState(false);
  const handlesRef = useRef(new Map<string, MediaUploadHandle>());

  useEffect(() => {
    const handles = handlesRef.current;
    return () => {
      handles.forEach((handle) => handle.cancel());
      handles.clear();
    };
  }, []);

  const updateAttachment = useCallback((key: string, patch: Partial<Attachment>) => {
    setAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  }, []);

  const beginUpload = useCallback(
    (key: string, picked: PickedMedia, uploadVisibility: PostVisibility) => {
      updateAttachment(key, { status: 'uploading', progress: 0, error: undefined });
      const handle = startMediaUpload(picked, {
        category: 'IMAGE',
        visibility: uploadVisibility,
        onProgress: (fraction) => updateAttachment(key, { progress: fraction }),
      });
      handlesRef.current.set(key, handle);
      handle.promise
        .then(({ mediaId }) => {
          handlesRef.current.delete(key);
          updateAttachment(key, { status: 'ready', mediaId, progress: 1 });
        })
        .catch((err) => {
          handlesRef.current.delete(key);
          if (err instanceof MediaUploadCancelledError) {
            setAttachments((prev) => prev.filter((a) => a.key !== key));
            return;
          }
          updateAttachment(key, {
            status: 'failed',
            error: err instanceof ApiError ? err.message : 'Upload failed. Tap retry.',
          });
        });
    },
    [updateAttachment],
  );

  const addImage = useCallback(async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      Alert.alert('Too many images', `A post can have at most ${MAX_ATTACHMENTS} images.`);
      return;
    }
    const picked = await pickImage();
    if (!picked) return;
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setAttachments((prev) => [
      ...prev,
      { key, status: 'uploading', localUri: picked.uri, picked, progress: 0 },
    ]);
    beginUpload(key, picked, visibility);
  }, [attachments.length, visibility, beginUpload]);

  const removeAttachment = useCallback((key: string) => {
    handlesRef.current.get(key)?.cancel();
    handlesRef.current.delete(key);
    setAttachments((prev) => prev.filter((a) => a.key !== key));
  }, []);

  const retryAttachment = useCallback(
    (attachment: Attachment) => {
      if (attachment.picked) beginUpload(attachment.key, attachment.picked, visibility);
    },
    [beginUpload, visibility],
  );

  const publish = useCallback(async () => {
    const trimmed = content.trim();
    const readyMediaIds = attachments
      .filter((a) => (a.status === 'ready' || a.status === 'existing') && a.mediaId)
      .map((a) => a.mediaId as string);

    if (attachments.some((a) => a.status === 'uploading')) {
      Alert.alert('Uploads still in progress', 'Wait for the images to finish uploading, or remove them.');
      return;
    }
    if (attachments.some((a) => a.status === 'failed')) {
      Alert.alert('Some images failed to upload', 'Retry or remove the failed images before posting.');
      return;
    }
    if (!trimmed && readyMediaIds.length === 0) {
      Alert.alert('Nothing to post', 'Write something or attach at least one image.');
      return;
    }

    setPublishing(true);
    try {
      const payload = {
        content: trimmed || undefined,
        visibility,
        mediaIds: readyMediaIds,
      };
      if (isEditing && existingPost) {
        await api.updatePost(existingPost.id, payload);
      } else {
        await api.createPost(payload);
      }
      navigation.goBack();
    } catch (err) {
      Alert.alert(
        isEditing ? 'Could not save changes' : 'Could not publish post',
        err instanceof ApiError ? err.message : 'Please try again.',
      );
    } finally {
      setPublishing(false);
    }
  }, [content, attachments, visibility, isEditing, existingPost, navigation]);

  if (!user) {
    return <SignInPrompt title="Sign in to post" message="You need an account to create posts." />;
  }

  const activeVisibilityHint = VISIBILITY_OPTIONS.find((o) => o.value === visibility)?.hint;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Text style={styles.backIcon}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isEditing ? 'Edit post' : 'New post'}</Text>
        <TouchableOpacity
          style={[styles.publishButton, publishing && styles.publishButtonDisabled]}
          onPress={publish}
          disabled={publishing}
          accessibilityLabel="Publish post"
        >
          {publishing ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.publishButtonText}>{isEditing ? 'Save' : 'Post'}</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <TextInput
          style={styles.contentInput}
          value={content}
          onChangeText={(text) => setContent(text.slice(0, MAX_CONTENT))}
          placeholder="What's on your mind?"
          multiline
          maxLength={MAX_CONTENT}
        />
        <Text style={styles.counter}>
          {content.length}/{MAX_CONTENT}
        </Text>

        <Text style={styles.sectionLabel}>Who can see this?</Text>
        <View style={styles.segmented}>
          {VISIBILITY_OPTIONS.map((option) => {
            const selected = option.value === visibility;
            return (
              <TouchableOpacity
                key={option.value}
                style={[styles.segment, selected && styles.segmentSelected]}
                onPress={() => setVisibility(option.value)}
                accessibilityLabel={`Visibility ${option.label}`}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.hint}>{activeVisibilityHint} Images upload with this visibility.</Text>

        <Text style={styles.sectionLabel}>Images</Text>
        <View style={styles.attachmentGrid}>
          {attachments.map((attachment) => {
            const uri = attachment.localUri || attachment.remoteUrl || undefined;
            return (
              <View key={attachment.key} style={styles.attachmentTile}>
                {uri ? (
                  <Image source={{ uri }} style={styles.attachmentImage} resizeMode="cover" />
                ) : (
                  <View style={[styles.attachmentImage, styles.attachmentPlaceholder]} />
                )}
                <TouchableOpacity
                  style={styles.removeButton}
                  onPress={() => removeAttachment(attachment.key)}
                  accessibilityLabel="Remove image"
                >
                  <Text style={styles.removeButtonText}>×</Text>
                </TouchableOpacity>
                {attachment.status === 'uploading' ? (
                  <View style={styles.progressOverlay}>
                    <Text style={styles.progressText}>
                      {Math.round(attachment.progress * 100)}%
                    </Text>
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${Math.round(attachment.progress * 100)}%` }]} />
                    </View>
                  </View>
                ) : null}
                {attachment.status === 'failed' ? (
                  <View style={styles.failedOverlay}>
                    <Text style={styles.failedText}>{attachment.error ?? 'Upload failed'}</Text>
                    <TouchableOpacity
                      style={styles.retryButton}
                      onPress={() => retryAttachment(attachment)}
                      accessibilityLabel="Retry upload"
                    >
                      <Text style={styles.retryButtonText}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            );
          })}
          {attachments.length < MAX_ATTACHMENTS ? (
            <TouchableOpacity style={styles.addButton} onPress={addImage} accessibilityLabel="Add image">
              <Text style={styles.addButtonIcon}>+</Text>
              <Text style={styles.addButtonText}>Add image</Text>
              <Text style={styles.addButtonCount}>
                {attachments.length}/{MAX_ATTACHMENTS}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEEF2',
  },
  backIcon: { fontSize: 30, color: '#007AFF', lineHeight: 32, paddingRight: 8 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#111111' },
  publishButton: { backgroundColor: '#007AFF', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 8 },
  publishButtonDisabled: { backgroundColor: '#A9D1FF' },
  publishButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  body: { padding: 16, paddingBottom: 40 },
  contentInput: {
    fontSize: 17,
    lineHeight: 24,
    minHeight: 130,
    textAlignVertical: 'top',
    color: '#111111',
  },
  counter: { alignSelf: 'flex-end', color: '#999999', fontSize: 12, marginTop: 4 },
  sectionLabel: { fontSize: 15, fontWeight: '700', color: '#111111', marginTop: 22, marginBottom: 10 },
  segmented: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#007AFF',
    borderRadius: 10,
    overflow: 'hidden',
  },
  segment: { flex: 1, paddingVertical: 10, alignItems: 'center', backgroundColor: '#FFFFFF' },
  segmentSelected: { backgroundColor: '#007AFF' },
  segmentText: { color: '#007AFF', fontWeight: '600', fontSize: 14 },
  segmentTextSelected: { color: '#FFFFFF' },
  hint: { color: '#888888', fontSize: 13, marginTop: 8, lineHeight: 18 },
  attachmentGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  attachmentTile: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#F0F1F5',
  },
  attachmentImage: { width: '100%', height: '100%' },
  attachmentPlaceholder: { backgroundColor: '#E5E7EE' },
  removeButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeButtonText: { color: '#FFFFFF', fontSize: 17, lineHeight: 19, fontWeight: '700' },
  progressOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  progressText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', marginBottom: 5 },
  progressTrack: { width: '100%', height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  progressFill: { height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
  failedOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(185,28,28,0.85)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  failedText: { color: '#FFFFFF', fontSize: 11, textAlign: 'center', marginBottom: 6 },
  retryButton: { backgroundColor: '#FFFFFF', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 5 },
  retryButtonText: { color: '#B91C1C', fontWeight: '700', fontSize: 12 },
  addButton: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#007AFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F9FF',
  },
  addButtonIcon: { fontSize: 26, color: '#007AFF', lineHeight: 28 },
  addButtonText: { color: '#007AFF', fontSize: 13, fontWeight: '600' },
  addButtonCount: { color: '#888888', fontSize: 11, marginTop: 2 },
});
