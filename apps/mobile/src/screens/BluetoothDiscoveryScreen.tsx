import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Button,
  FlatList,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  isSupported,
  hasPermissions,
  startAdvertising,
  stopAdvertising,
  startDiscovery,
  stopDiscovery,
  getConnectedEndpoints,
  requestConnection,
  acceptConnection,
  rejectConnection,
  disconnectAll,
  onDeviceFoundDevice,
  onDeviceLostDevice,
  onConnectionInitiatedDevice,
  onConnectionResultDevice,
  onBluetoothError,
  type BluetoothDevice,
} from "../modules/bluetooth";

export default function BluetoothDiscoveryScreen({
  navigation,
}: any) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [permissionsGranted, setPermissionsGranted] = useState<boolean | null>(
    null
  );
  const [mode, setMode] = useState<"idle" | "advertise" | "discover">("idle");
  const [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [pendingRequests, setPendingRequests] = useState<{
    endpointId: string;
    deviceName: string;
  }[]>([]);
  const [connectedPeers, setConnectedPeers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [myAlias, setMyAlias] = useState("Anonymous");

  const checkSupport = useCallback(async () => {
    const sup = isSupported();
    setSupported(sup);
    if (sup) {
      const perms = await hasPermissions();
      setPermissionsGranted(perms);
    }
  }, []);

  useEffect(() => {
    void checkSupport();
  }, [checkSupport]);

  useEffect(() => {
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onDeviceFoundDevice((device) => {
        setDevices((prev) => {
          if (prev.find((d) => d.id === device.id)) return prev;
          return [...prev, device];
        });
      })
    );

    unsubs.push(
      onDeviceLostDevice((deviceId: string) => {
        setDevices((prev) => prev.filter((d) => d.id !== deviceId));
        setPendingRequests((prev) =>
          prev.filter((r) => r.endpointId !== deviceId)
        );
      })
    );

    unsubs.push(
      onConnectionInitiatedDevice((endpointId: string, deviceName: string) => {
        setPendingRequests((prev) => {
          if (prev.find((r) => r.endpointId === endpointId)) return prev;
          return [...prev, { endpointId, deviceName }];
        });
        Alert.alert("Connection Request", `${deviceName} wants to connect.`, [
          { text: "Reject", style: "cancel" },
          {
            text: "Accept",
            onPress: () => {
              void acceptConnection(endpointId).catch((err: any) =>
                setError(err.message)
              );
            },
          },
        ]);
      })
    );

    unsubs.push(
      onConnectionResultDevice(async (result: {
        endpointId: string;
        success: boolean;
        deviceName?: string;
      }) => {
        if (result.success) {
          setPendingRequests((prev) =>
            prev.filter((r) => r.endpointId !== result.endpointId)
          );
          const endpoints = await getConnectedEndpoints();
          setConnectedPeers(endpoints);
        } else {
          setPendingRequests((prev) =>
            prev.filter((r) => r.endpointId !== result.endpointId)
          );
        }
      })
    );

    unsubs.push(
      onBluetoothError((err: { code: string; message: string }) => {
        setError(err.message);
      })
    );

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, []);

  const handleRequestPermissions = useCallback(async () => {
    const perms = await hasPermissions();
    setPermissionsGranted(perms);
    if (perms) {
      setError(null);
    } else {
      setError(
        "Bluetooth permissions are required. Please grant them in Android settings."
      );
    }
  }, []);

  const handleToggleAdvertise = useCallback(async () => {
    if (mode === "advertise") {
      await stopAdvertising();
      setMode("idle");
    } else {
      if (mode === "discover") await stopDiscovery();
      await startAdvertising(myAlias);
      setMode("advertise");
    }
  }, [mode, myAlias]);

  const handleToggleDiscover = useCallback(async () => {
    if (mode === "discover") {
      await stopDiscovery();
      setMode("idle");
    } else {
      if (mode === "advertise") await stopAdvertising();
      await startDiscovery();
      setMode("discover");
    }
  }, [mode]);

  const handleConnect = useCallback(
    (endpointId: string, deviceName: string) => {
      Alert.alert(
        "Connect",
        `Send connection request to ${deviceName}?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Request",
            onPress: async () => {
              try {
                await requestConnection(endpointId, myAlias);
              } catch (err: any) {
                setError(err.message);
              }
            },
          },
        ]
      );
    },
    [myAlias]
  );

  const handleGoToChat = useCallback(
    (endpointId: string, deviceName: string) => {
      navigation.navigate("BluetoothChat", {
        endpointId,
        deviceName,
      });
    },
    [navigation]
  );

  if (supported === null) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" />
        <Text style={styles.muted}>Checking Bluetooth support…</Text>
      </SafeAreaView>
    );
  }

  if (!supported) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.errorText}>
          Bluetooth Nearby Chat is only available on Android.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Bluetooth Nearby Chat</Text>
          <Text style={styles.muted}>
            Anonymous peer-to-peer chat over Bluetooth (Nearby Connections)
          </Text>

          {permissionsGranted === null ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" />
              <Text style={styles.muted}>Checking permissions…</Text>
            </View>
          ) : permissionsGranted === false ? (
            <View style={styles.permissionsRow}>
              <Text style={styles.permissionsText}>
                Bluetooth permissions not granted.
              </Text>
              <Button
                title="Check Permissions"
                onPress={handleRequestPermissions}
                color="#007AFF"
              />
            </View>
          ) : null}

          {error && (
            <View style={styles.errorStrip}>
              <Text style={styles.errorStripText}>{error}</Text>
            </View>
          )}

          <View style={styles.modeControls}>
            <Text style={styles.modeTitle}>Your alias</Text>
            <TextInput
              style={styles.aliasInput}
              value={myAlias}
              onChangeText={setMyAlias}
              placeholder="Anonymous"
              maxLength={32}
              editable={permissionsGranted === true}
            />
            <View style={styles.buttonsRow}>
              <TouchableOpacity
                style={[
                  styles.modeButton,
                  mode === "advertise" && styles.modeButtonActive,
                ]}
                onPress={handleToggleAdvertise}
                disabled={permissionsGranted !== true}
              >
                <Text style={styles.modeButtonText}>
                  {mode === "advertise" ? "Stop Advertising" : "Advertise"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modeButton,
                  mode === "discover" && styles.modeButtonActive,
                ]}
                onPress={handleToggleDiscover}
                disabled={permissionsGranted !== true}
              >
                <Text style={styles.modeButtonText}>
                  {mode === "discover" ? "Stop Discovery" : "Discover"}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.muted}>
              {mode === "advertise"
                ? "You are discoverable by nearby devices."
                : mode === "discover"
                  ? "Scanning for nearby devices…"
                  : "Idle — start advertising or discovery."}
            </Text>
          </View>
        </View>

        {pendingRequests.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Incoming Requests</Text>
            {pendingRequests.map((req: { endpointId: string; deviceName: string }) => (
              <View key={req.endpointId} style={styles.requestRow}>
                <Text style={styles.requestText}>
                  {req.deviceName} wants to connect
                </Text>
                <View style={styles.requestButtons}>
                  <TouchableOpacity
                    style={styles.rejectButton}
                    onPress={() => {
                      void rejectConnection(req.endpointId).catch((err: any) =>
                        setError(err.message)
                      );
                      setPendingRequests((prev) =>
                        prev.filter((r) => r.endpointId !== req.endpointId)
                      );
                    }}
                  >
                    <Text style={styles.rejectButtonText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.acceptButton}
                    onPress={() => {
                      void acceptConnection(req.endpointId).catch((err: any) =>
                        setError(err.message)
                      );
                    }}
                  >
                    <Text style={styles.acceptButtonText}>Accept</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Nearby Devices</Text>
          {(mode === "discover" && devices.length === 0) ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" />
              <Text style={styles.muted}>Scanning…</Text>
            </View>
          ) : devices.length === 0 ? (
            <Text style={styles.muted}>No devices discovered yet.</Text>
          ) : (
            <FlatList
              data={devices}
              keyExtractor={(item: BluetoothDevice) => item.id}
              renderItem={({ item }: { item: BluetoothDevice }) => {
                const alreadyConnected = connectedPeers.includes(item.id);
                return (
                  <TouchableOpacity
                    style={[
                      styles.deviceRow,
                      alreadyConnected && styles.deviceRowConnected,
                    ]}
                    onPress={
                      alreadyConnected
                        ? () => handleGoToChat(item.id, item.name)
                        : () => handleConnect(item.id, item.name)
                    }
                    disabled={alreadyConnected ? false : permissionsGranted !== true}
                  >
                    <View style={styles.deviceInfo}>
                      <Text style={styles.deviceName}>{item.name}</Text>
                      <Text style={styles.deviceId}>{item.id}</Text>
                    </View>
                    <Text style={styles.deviceStatus}>
                      {alreadyConnected ? "Connected" : "Connect"}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Connected Peers</Text>
          {connectedPeers.length === 0 ? (
            <Text style={styles.muted}>No active connections.</Text>
          ) : (
            <FlatList
              data={connectedPeers}
              keyExtractor={(item: string) => item}
              renderItem={({ item }: { item: string }) => {
                const device = devices.find((d) => d.id === item);
                return (
                  <TouchableOpacity
                    style={styles.connectedRow}
                    onPress={() => handleGoToChat(item, device?.name ?? item)}
                  >
                    <Text style={styles.connectedName}>
                      {device?.name ?? item}
                    </Text>
                    <TouchableOpacity
                      style={styles.disconnectButton}
                      onPress={() => {
                        void disconnectAll().catch((err: any) => setError(err.message));
                      }}
                    >
                      <Text style={styles.disconnectButtonText}>Disconnect All</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>

        <View style={styles.spacer} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FAFAFA",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 80,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 8,
    color: "#111",
  },
  muted: {
    color: "#666",
    fontSize: 13,
    marginBottom: 8,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  errorText: {
    color: "#D64545",
    fontSize: 14,
    textAlign: "center",
    marginTop: 20,
  },
  permissionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 10,
  },
  permissionsText: {
    fontSize: 13,
    color: "#D64545",
  },
  errorStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF1F1",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 10,
  },
  errorStripText: {
    color: "#D64545",
    fontSize: 13,
    flex: 1,
  },
  modeControls: {
    marginTop: 12,
  },
  modeTitle: {
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 6,
    color: "#333",
  },
  aliasInput: {
    borderWidth: 1,
    borderColor: "#D1D1D6",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 12,
    color: "#111",
  },
  buttonsRow: {
    flexDirection: "row",
    gap: 8,
  },
  modeButton: {
    flex: 1,
    backgroundColor: "#F2F2F2",
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
  },
  modeButtonActive: {
    backgroundColor: "#007AFF",
  },
  modeButtonText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  requestRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  requestText: {
    fontSize: 14,
    color: "#111",
    flex: 1,
  },
  requestButtons: {
    flexDirection: "row",
    gap: 8,
  },
  rejectButton: {
    backgroundColor: "#F2F2F2",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  rejectButtonText: {
    color: "#D64545",
    fontWeight: "600",
    fontSize: 12,
  },
  acceptButton: {
    backgroundColor: "#E3F2FD",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  acceptButtonText: {
    color: "#007AFF",
    fontWeight: "600",
    fontSize: 12,
  },
  deviceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  deviceRowConnected: {
    borderLeftColor: "#007AFF",
    borderLeftWidth: 3,
    paddingLeft: 13,
  },
  deviceInfo: {
    flex: 1,
  },
  deviceName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111",
  },
  deviceId: {
    fontSize: 11,
    color: "#999",
    marginTop: 2,
  },
  deviceStatus: {
    fontSize: 13,
    fontWeight: "600",
    color: "#007AFF",
  },
  connectedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  connectedName: {
    fontSize: 14,
    color: "#111",
    fontWeight: "600",
  },
  disconnectButton: {
    backgroundColor: "#F2F2F2",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  disconnectButtonText: {
    color: "#D64545",
    fontWeight: "600",
    fontSize: 12,
  },
  spacer: {
    height: 20,
  },
});
