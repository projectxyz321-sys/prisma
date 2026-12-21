import React, { useCallback, useEffect, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  sendMessage,
  disconnect,
  onMessageReceivedDevice,
  onConnectionClosedDevice,
  type BluetoothMessage,
} from "../modules/bluetooth";
import PremiumButton from "../components/ui/PremiumButton";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

interface RouteParams {
  endpointId: string;
  deviceName: string;
}

export default function BluetoothChatScreen({
  route,
  navigation,
}: any) {
  const { endpointId, deviceName }: RouteParams = route.params ?? {};
  const insets = useSafeAreaInsets();

  const [messages, setMessages] = useState<BluetoothMessage[]>([]);
  const [input, setInput] = useState("");
  const [connected, setConnected] = useState(true);
  const [sending, setSending] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const flatListRef = React.useRef<FlatList<BluetoothMessage>>(null);

  let clientIdCounter = 0;
  const genMessageId = useCallback((): string => {
    clientIdCounter += 1;
    return `bt-${Date.now().toString(36)}-${clientIdCounter.toString(36)}`;
  }, []);

  const scrollToBottom = useCallback(() => {
    flatListRef.current?.scrollToEnd({ animated: true });
  }, []);

  useEffect(() => {
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onMessageReceivedDevice(({ endpointId: epId, message }: { endpointId: string; message: string }) => {
        if (epId !== endpointId) return;
        const id = `incoming-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id,
            endpointId: epId,
            content: message,
            sender: "them",
            timestamp: Date.now(),
            status: "delivered",
          },
        ]);
        void scrollToBottom();
      })
    );

    unsubs.push(
      onConnectionClosedDevice((closedEndpointId: string) => {
        if (closedEndpointId !== endpointId) return;
        setConnected(false);
        setError("Connection lost.");
      })
    );

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [endpointId, scrollToBottom]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !connected) return;
    const id = genMessageId();
    const msg: BluetoothMessage = {
      id,
      endpointId,
      content: text,
      sender: "me",
      timestamp: Date.now(),
      status: "sending",
    };
    setMessages((prev) => [...prev, msg]);
    setInput("");
    setSending((prev) => new Set([...prev, id]));
    void scrollToBottom();

    try {
      await sendMessage(endpointId, text);
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, status: "sent" as const } : m))
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, status: "failed" as const } : m))
      );
      setError(err.message || "Failed to send message.");
    } finally {
      setSending((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, [input, connected, endpointId, scrollToBottom]);

  const handleDisconnect = useCallback(async () => {
    try {
      await disconnect(endpointId);
    } catch {
      // Ignore errors on disconnect
    }
    navigation.goBack();
  }, [endpointId, navigation]);

  const renderItem = useCallback(
    ({ item }: { item: BluetoothMessage }) => {
      const isMine = item.sender === "me";
      return (
        <View
          style={[
            styles.bubbleRow,
            isMine ? styles.bubbleRowMine : styles.bubbleRowTheirs,
          ]}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs]}
          >
            <Text style={[styles.bubbleText, isMine ? styles.bubbleTextMine : null]}>
              {item.content}
            </Text>
            <View style={styles.bubbleFooter}>
              <Text style={[styles.bubbleTime, isMine ? styles.bubbleTimeMine : null]}>
                {new Date(item.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </Text>
              {isMine && (
                <Text style={[styles.receipt, getReceiptStyle(item.status)]}>
                  {item.status === "failed"
                    ? "Failed"
                    : item.status === "sending"
                      ? "Sending…"
                      : "✓"}
                </Text>
              )}
            </View>
          </TouchableOpacity>
        </View>
      );
    },
    []
  );

  if (!endpointId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text style={styles.errorText}>No peer specified.</Text>
          <Text style={styles.muted}>This chat session is not available.</Text>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={handleDisconnect}
        >
          <Text style={styles.backText}>‹</Text>
        </TouchableOpacity>
        <View style={styles.headerMain}>
          <Text style={styles.headerName}>{deviceName}</Text>
          <Text style={styles.headerStatus}>
            {connected ? "Connected" : "Disconnected"}
          </Text>
        </View>
        {connected ? (
          <TouchableOpacity
            style={styles.disconnectButton}
            onPress={handleDisconnect}
          >
            <Text style={styles.disconnectText}>Disconnect</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {error && (
        <View style={styles.errorStrip}>
          <Text style={styles.errorStripText}>{error}</Text>
        </View>
      )}

      {!connected && (
        <View style={styles.center}>
          <Text style={styles.muted}>Not connected to {deviceName}.</Text>
        </View>
      )}

      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No messages yet. Say hello to {deviceName}!
            </Text>
          </View>
        }
      />

      {connected && (
        <KeyboardAvoidingView
          style={styles.composerContainer}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder="Message…"
              maxLength={4000}
              returnKeyType="send"
              onSubmitEditing={handleSend}
              blurOnSubmit={false}
              editable={connected}
            />
            <PremiumButton
              variant="primary"
              onPress={handleSend}
              disabled={!input.trim() || sending.size > 0 || !connected}
              style={styles.sendButton}
              textStyle={styles.sendButtonText}
              accessibilityLabel="Send message"
            >
              Send
            </PremiumButton>
          </View>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const getReceiptStyle = (status: BluetoothMessage["status"]) => {
  switch (status) {
    case "failed":
      return styles.receiptFailed;
    case "sending":
      return styles.receiptSending;
    default:
      return styles.receiptSent;
  }
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3],
    paddingBottom: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  backButton: {
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  backText: {
    color: colors.primary,
    fontSize: 28,
    lineHeight: 30,
  },
  headerMain: {
    flex: 1,
    marginLeft: spacing[3],
  },
  headerName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  headerStatus: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
    marginTop: spacing[0],
  },
  disconnectButton: {
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  disconnectText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.error,
  },
  errorStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(248, 113, 113, 0.1)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.md,
    marginHorizontal: spacing[4],
    marginTop: spacing[2],
  },
  errorStripText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
    flex: 1,
  },
  errorText: {
    color: colors.error,
    fontSize: typography.fontSize.base,
    textAlign: "center",
    marginTop: spacing[5],
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing[8],
  },
  muted: {
    color: colors.textMuted,
    fontSize: typography.fontSize.base,
  },
  empty: {
    paddingTop: spacing[6],
    alignItems: "center",
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: typography.fontSize.base,
  },
  listContent: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  bubbleRow: {
    marginVertical: spacing[1],
  },
  bubbleRowMine: {
    alignItems: "flex-end",
  },
  bubbleRowTheirs: {
    alignItems: "flex-start",
  },
  bubble: {
    maxWidth: "78%",
    borderRadius: radii.lg,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: radii.sm,
  },
  bubbleTheirs: {
    backgroundColor: colors.surfaceElevated,
    borderBottomLeftRadius: radii.sm,
  },
  bubbleText: {
    fontSize: typography.fontSize.base,
    color: colors.textPrimary,
  },
  bubbleTextMine: {
    color: colors.textOnPrimary,
  },
  bubbleFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginTop: spacing[0],
  },
  bubbleTime: {
    fontSize: typography.fontSize.xs,
    color: colors.textMuted,
    marginRight: spacing[1],
  },
  bubbleTimeMine: {
    color: "rgba(255,255,255,0.8)",
  },
  receipt: {
    fontSize: typography.fontSize.xs,
  },
  receiptSent: {
    color: "rgba(255,255,255,0.85)",
  },
  receiptSending: {
    color: "rgba(255,255,255,0.7)",
  },
  receiptFailed: {
    color: colors.error,
    fontWeight: typography.fontWeight.semibold,
  },
  composerContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceElevated,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceElevated,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.xl,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    fontSize: typography.fontSize.base,
    maxHeight: 110,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: spacing[2],
  },
  sendButtonText: {
    color: colors.textOnPrimary,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.base,
  },
});
