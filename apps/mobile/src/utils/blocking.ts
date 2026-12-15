import { Alert } from 'react-native';
import { api, ApiError } from '../services/api';

// Phase 6: shared block/unblock confirmation flows (Alert-based, matching
// the app's existing confirm patterns). Server errors are surfaced as-is.
export function confirmBlockUser(userId: string, label: string, onDone?: () => void): void {
  Alert.alert(
    `Block ${label}?`,
    'They will not be able to message you, send friend requests, or interact with your posts. Their posts and comments will be hidden from you.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.blockUser(userId);
            Alert.alert('User blocked', `${label} has been blocked.`, [
              { text: 'OK', onPress: onDone },
            ]);
          } catch (err) {
            Alert.alert(
              'Could not block user',
              err instanceof ApiError ? err.message : 'Please try again.',
            );
          }
        },
      },
    ],
  );
}

export function confirmUnblockUser(userId: string, label: string, onDone?: () => void): void {
  Alert.alert(`Unblock ${label}?`, 'They will be able to interact with you again.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Unblock',
      style: 'destructive',
      onPress: async () => {
        try {
          await api.unblockUser(userId);
          Alert.alert('User unblocked', `${label} has been unblocked.`, [
            { text: 'OK', onPress: onDone },
          ]);
        } catch (err) {
          Alert.alert(
            'Could not unblock user',
            err instanceof ApiError ? err.message : 'Please try again.',
          );
        }
      },
    },
  ]);
}
