import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  api,
  ApiError,
  REPORT_REASON_OPTIONS,
  type ReportReasonValue,
  type ReportTargetType,
} from '../services/api';

// Phase 6: shared report sheet (user / post / comment / message).
// Reason selection is required; description is optional. Server-side
// validation, duplicate checks, and rate limits produce the errors shown.
export default function ReportModal({
  visible,
  onClose,
  targetType,
  targetId,
  targetLabel,
  onSubmitted,
}: {
  visible: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel?: string;
  onSubmitted?: () => void;
}) {
  const [reason, setReason] = useState<ReportReasonValue>('SPAM');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setReason('SPAM');
      setDescription('');
      setError(null);
      setSubmitting(false);
    }
  }, [visible, targetType, targetId]);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.createReport({
        targetType,
        targetId,
        reason,
        description: description.trim() ? description.trim() : undefined,
      });
      onSubmitted?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not submit your report. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>Report{targetLabel ? ` ${targetLabel}` : ''}</Text>
          <Text style={styles.subtitle}>
            Choose a reason. Our moderation team will review it privately.
          </Text>

          <View style={styles.reasons}>
            {REPORT_REASON_OPTIONS.map((option) => {
              const selected = option.value === reason;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={styles.reasonRow}
                  onPress={() => setReason(option.value)}
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                >
                  <View style={[styles.radio, selected && styles.radioSelected]} />
                  <Text style={[styles.reasonLabel, selected && styles.reasonLabelSelected]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            style={styles.description}
            value={description}
            onChangeText={setDescription}
            placeholder="Additional details (optional)"
            multiline
            maxLength={500}
            editable={!submitting}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelButton} onPress={onClose} disabled={submitting}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitButton, submitting && styles.submitButtonDisabled]}
              onPress={submit}
              disabled={submitting}
              accessibilityLabel="Submit report"
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.submitButtonText}>Submit report</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
  },
  title: { fontSize: 19, fontWeight: 'bold', color: '#111111', marginBottom: 6 },
  subtitle: { fontSize: 14, color: '#666666', marginBottom: 14 },
  reasons: { gap: 4, marginBottom: 12 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#999999',
    marginRight: 10,
  },
  radioSelected: { borderColor: '#007AFF', backgroundColor: '#007AFF' },
  reasonLabel: { fontSize: 15, color: '#333333' },
  reasonLabelSelected: { color: '#111111', fontWeight: '600' },
  description: {
    borderWidth: 1,
    borderColor: '#CCCCCC',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    minHeight: 64,
    textAlignVertical: 'top',
    marginBottom: 10,
  },
  error: { color: '#B3261E', fontSize: 14, marginBottom: 10 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
  cancelButton: { paddingHorizontal: 16, paddingVertical: 10 },
  cancelButtonText: { color: '#007AFF', fontSize: 15, fontWeight: '600' },
  submitButton: { backgroundColor: '#007AFF', borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  submitButtonDisabled: { backgroundColor: '#A9D1FF' },
  submitButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
});
