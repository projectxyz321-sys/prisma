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
        <Text style={styles.errorText}>No peer specified.</Text>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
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
            <TouchableOpacity
              style={[
                styles.sendButton,
                !input.trim() || sending.size > 0
                  ? styles.sendButtonDisabled
                  : null,
              ]}
              onPress={handleSend}
              disabled={!input.trim() || sending.size > 0 || !connected}
            >
              <Text style={styles.sendButtonText}>Send</Text>
            </TouchableOpacity>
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
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5E5",
  },
  backButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  backText: {
    color: "#007AFF",
    fontSize: 28,
    lineHeight: 30,
  },
  headerMain: {
    flex: 1,
    marginLeft: 10,
  },
  headerName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111",
  },
  headerStatus: {
    fontSize: 12,
    color: "#4CAF50",
    marginTop: 1,
  },
  disconnectButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  disconnectText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#D64545",
  },
  errorStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF1F1",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    marginHorizontal: 16,
    marginTop: 8,
  },
  errorStripText: {
    color: "#D64545",
    fontSize: 13,
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  muted: {
    color: "#666666",
    fontSize: 15,
  },
  empty: {
    paddingTop: 60,
    alignItems: "center",
  },
  emptyText: {
    color: "#666666",
    fontSize: 15,
  },
  errorText: {
    color: "#D64545",
    fontSize: 14,
    textAlign: "center",
    marginTop: 20,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bubbleRow: {
    marginVertical: 3,
  },
  bubbleRowMine: {
    alignItems: "flex-end",
  },
  bubbleRowTheirs: {
    alignItems: "flex-start",
  },
  bubble: {
    maxWidth: "78%",
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleMine: {
    backgroundColor: "#007AFF",
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: "#EDEDEF",
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    fontSize: 15,
    color: "#000",
  },
  bubbleTextMine: {
    color: "#FFFFFF",
  },
  bubbleFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginTop: 3,
  },
  bubbleTime: {
    fontSize: 11,
    color: "#8E8E93",
    marginRight: 4,
  },
  bubbleTimeMine: {
    color: "rgba(255,255,255,0.8)",
  },
  receipt: {
    fontSize: 11,
  },
  receiptSent: {
    color: "rgba(255,255,255,0.85)",
  },
  receiptSending: {
    color: "rgba(255,255,255,0.7)",
  },
  receiptFailed: {
    color: "#FFB3BA",
    fontWeight: "600",
  },
  composerContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#E5E5E5",
    backgroundColor: "#FFFFFF",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#E5E5E5",
    backgroundColor: "#FFFFFF",
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#D1D1D6",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 15,
    maxHeight: 110,
    backgroundColor: "#F9F9FB",
    color: "#111",
  },
  sendButton: {
    backgroundColor: "#007AFF",
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginLeft: 8,
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
  sendButtonText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
});
