import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import PremiumCard from "../components/ui/PremiumCard";
import PremiumButton from "../components/ui/PremiumButton";
import StateBlock from "../components/ui/StateBlock";
import { colors } from "../theme/colors";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typography } from "../theme/typography";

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
        <StateBlock type="loading" title="Checking Bluetooth support…" />
      </SafeAreaView>
    );
  }

  if (!supported) {
    return (
      <SafeAreaView style={styles.container}>
        <StateBlock
          type="error"
          title="Not available"
          subtitle="Bluetooth Nearby Chat is only available on Android."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <PremiumCard
          style={styles.headerCard}
          elevated={true}
          bordered={true}
          padding={spacing[4]}
        >
          <Text style={styles.sectionTitle}>Bluetooth Nearby Chat</Text>
          <Text style={styles.muted}>
            Anonymous peer-to-peer chat over Bluetooth (Nearby Connections)
          </Text>

          {permissionsGranted === null ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.muted}>Checking permissions…</Text>
            </View>
          ) : permissionsGranted === false ? (
            <View style={styles.permissionsRow}>
              <Text style={styles.permissionsText}>
                Bluetooth permissions not granted.
              </Text>
              <PremiumButton
                variant="outline"
                onPress={handleRequestPermissions}
                textStyle={styles.permissionsButtonText}
                style={styles.permissionsButton}
                accessibilityLabel="Check Bluetooth permissions"
              >
                Check Permissions
              </PremiumButton>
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
        </PremiumCard>

        {pendingRequests.length > 0 && (
          <PremiumCard
            style={styles.requestCard}
            elevated={true}
            bordered={true}
            padding={spacing[4]}
          >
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
          </PremiumCard>
        )}

        <PremiumCard
          style={styles.devicesCard}
          elevated={true}
          bordered={true}
          padding={spacing[4]}
        >
          <Text style={styles.sectionTitle}>Nearby Devices</Text>
          {(mode === "discover" && devices.length === 0) ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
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
        </PremiumCard>

        <PremiumCard
          style={styles.peersCard}
          elevated={true}
          bordered={true}
          padding={spacing[4]}
        >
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
                        void disconnectAll().catch((err: any) =>
                          setError(err.message)
                        );
                      }}
                    >
                      <Text style={styles.disconnectButtonText}>
                        Disconnect All
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </PremiumCard>

        <View style={styles.spacer} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing[4],
    paddingBottom: spacing[8],
  },
  headerCard: {
    marginBottom: spacing[3],
  },
  requestCard: {
    marginBottom: spacing[3],
  },
  devicesCard: {
    marginBottom: spacing[3],
  },
  peersCard: {
    marginBottom: spacing[3],
  },
  sectionTitle: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.bold,
    color: colors.textPrimary,
    marginBottom: spacing[2],
  },
  muted: {
    color: colors.textMuted,
    fontSize: typography.fontSize.sm,
    marginBottom: spacing[2],
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingVertical: spacing[1],
  },
  errorText: {
    color: colors.error,
    fontSize: typography.fontSize.base,
    textAlign: "center",
    marginTop: spacing[5],
  },
  permissionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    marginTop: spacing[3],
  },
  permissionsText: {
    fontSize: typography.fontSize.sm,
    color: colors.textSecondary,
  },
  permissionsButton: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3],
  },
  permissionsButtonText: {
    color: colors.primary,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  errorStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(248, 113, 113, 0.1)",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.md,
    marginTop: spacing[3],
  },
  errorStripText: {
    color: colors.error,
    fontSize: typography.fontSize.sm,
    flex: 1,
  },
  modeControls: {
    marginTop: spacing[4],
  },
  modeTitle: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textSecondary,
    marginBottom: spacing[2],
  },
  aliasInput: {
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radii.lg,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    fontSize: typography.fontSize.base,
    marginBottom: spacing[3],
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  buttonsRow: {
    flexDirection: "row",
    gap: spacing[2],
  },
  modeButton: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.lg,
    paddingVertical: spacing[3],
    alignItems: "center",
  },
  modeButtonActive: {
    backgroundColor: colors.primary,
  },
  modeButtonText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  requestRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  requestText: {
    fontSize: typography.fontSize.base,
    color: colors.textPrimary,
    flex: 1,
  },
  requestButtons: {
    flexDirection: "row",
    gap: spacing[2],
  },
  rejectButton: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.md,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  rejectButtonText: {
    color: colors.error,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  acceptButton: {
    backgroundColor: colors.primaryLight,
    borderRadius: radii.md,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  acceptButtonText: {
    color: colors.primary,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  deviceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  deviceRowConnected: {
    borderLeftColor: colors.primary,
    borderLeftWidth: 3,
    paddingLeft: spacing[3],
  },
  deviceInfo: {
    flex: 1,
  },
  deviceName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.textPrimary,
  },
  deviceId: {
    fontSize: typography.fontSize.xs,
    color: colors.textMuted,
    marginTop: spacing[0],
  },
  deviceStatus: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.primary,
  },
  connectedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  connectedName: {
    fontSize: typography.fontSize.base,
    color: colors.textPrimary,
    fontWeight: typography.fontWeight.semibold,
  },
  disconnectButton: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.md,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  disconnectButtonText: {
    color: colors.error,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  spacer: {
    height: spacing[6],
  },
});
