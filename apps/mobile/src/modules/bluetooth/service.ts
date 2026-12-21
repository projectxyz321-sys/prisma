import {
  EventEmitter,
  requireOptionalNativeModule,
} from "expo-modules-core";
import { Platform } from "react-native";
import type { BluetoothDevice, BluetoothError } from "./types";

type NearbyModule = any;

// Resolve the native module defensively. It is registered by the autolinkable
// local module (`modules/nearby-connections`) but may be absent (web, stale
// build, or a build without the module), so never assume it exists.
const NearbyConnections: NearbyModule | null =
  Platform.OS === "android"
    ? requireOptionalNativeModule<NearbyModule>("NearbyConnections")
    : null;

const MODULE_AVAILABLE = NearbyConnections != null;

const SUPPORTED = Platform.OS === "android";

// A no-op emitter keeps module-level subscriptions safe when the native
// module is missing (previously `new EventEmitter(undefined)` threw
// "Value is undefined, expected an Object" at import time).
const emitter = (MODULE_AVAILABLE
  ? new EventEmitter(NearbyConnections as any)
  : {
      addListener: (
        _eventName: string,
        _listener: (payload: any) => void
      ) => ({ remove: () => {} }),
    }) as {
  addListener: (
    eventName: string,
    listener: (payload: any) => void
  ) => { remove: () => void };
};

function requireModule(): NearbyModule {
  if (!MODULE_AVAILABLE || !NearbyConnections) {
    throw new Error(
      "Nearby Connections native module is not available in this build."
    );
  }
  return NearbyConnections;
}

let listeners: (() => void)[] = [];

type DeviceFoundHandler = (device: BluetoothDevice) => void;
type DeviceLostHandler = (deviceId: string) => void;
type ConnectionInitiatedHandler = (
  endpointId: string,
  deviceName: string
) => void;
type ConnectionResultHandler = (result: {
  endpointId: string;
  success: boolean;
  deviceName?: string;
}) => void;
type MessageReceivedHandler = (message: {
  endpointId: string;
  message: string;
}) => void;
type ConnectionClosedHandler = (endpointId: string) => void;
type ErrorHandler = (error: BluetoothError) => void;

let onDeviceFound: DeviceFoundHandler | null = null;
let onDeviceLost: DeviceLostHandler | null = null;
let onConnectionInitiated: ConnectionInitiatedHandler | null = null;
let onConnectionResult: ConnectionResultHandler | null = null;
let onMessageReceived: MessageReceivedHandler | null = null;
let onConnectionClosed: ConnectionClosedHandler | null = null;
let onError: ErrorHandler | null = null;

export function isSupported(): boolean {
  return SUPPORTED;
}

export async function hasPermissions(): Promise<boolean> {
  if (!SUPPORTED || !MODULE_AVAILABLE) return false;
  return requireModule().hasBluetoothPermissions();
}

export async function startAdvertising(alias?: string): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().startAdvertising(alias ?? "Anonymous");
}

export async function stopAdvertising(): Promise<void> {
  if (!SUPPORTED) return;
  await requireModule().stopAdvertising();
}

export async function startDiscovery(): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().startDiscovery();
}

export async function stopDiscovery(): Promise<void> {
  if (!SUPPORTED) return;
  await requireModule().stopDiscovery();
}

export async function getDiscoveredDevices(): Promise<BluetoothDevice[]> {
  if (!SUPPORTED || !MODULE_AVAILABLE) return [];
  const result = await requireModule().getDiscoveredDevices();
  return (result as any[]).map((d: any) => ({
    id: d.endpointId,
    name: d.deviceName,
  }));
}

export async function getConnectedEndpoints(): Promise<string[]> {
  if (!SUPPORTED || !MODULE_AVAILABLE) return [];
  return requireModule().getConnectedEndpoints();
}

export async function requestConnection(
  endpointId: string,
  alias?: string
): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().requestConnection(endpointId, alias ?? "Anonymous");
}

export async function acceptConnection(endpointId: string): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().acceptConnection(endpointId);
}

export async function rejectConnection(endpointId: string): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().rejectConnection(endpointId);
}

export async function sendMessage(
  endpointId: string,
  message: string
): Promise<void> {
  if (!SUPPORTED) throw new Error("Bluetooth not supported on this platform");
  await requireModule().sendMessage(endpointId, message);
}

export async function disconnect(endpointId: string): Promise<void> {
  if (!SUPPORTED) return;
  await requireModule().disconnect(endpointId);
}

export async function disconnectAll(): Promise<void> {
  if (!SUPPORTED) return;
  const endpoints = await getConnectedEndpoints();
  for (const id of endpoints) {
    await disconnect(id);
  }
}

export function onDeviceFoundDevice(handler: DeviceFoundHandler): () => void {
  if (!SUPPORTED) return () => {};
  onDeviceFound = handler;
  const sub = (emitter as any).addListener("onDeviceFound", (e: any) => {
    onDeviceFound?.({
      id: e.endpointId,
      name: e.deviceName ?? e.name,
    });
  });
  listeners.push(sub.remove);
  return sub.remove;
}

export function onDeviceLostDevice(handler: DeviceLostHandler): () => void {
  if (!SUPPORTED) return () => {};
  onDeviceLost = handler;
  const sub = (emitter as any).addListener("onDeviceLost", (e: any) => {
    onDeviceLost?.(e.endpointId);
  });
  listeners.push(sub.remove);
  return sub.remove;
}

export function onConnectionInitiatedDevice(
  handler: ConnectionInitiatedHandler
): () => void {
  if (!SUPPORTED) return () => {};
  onConnectionInitiated = handler;
  const sub = (emitter as any).addListener(
    "onConnectionInitiated",
    (e: any) => {
      onConnectionInitiated?.(e.endpointId, e.deviceName);
    }
  );
  listeners.push(sub.remove);
  return sub.remove;
}

export function onConnectionResultDevice(
  handler: ConnectionResultHandler
): () => void {
  if (!SUPPORTED) return () => {};
  onConnectionResult = handler;
  const sub = (emitter as any).addListener("onConnectionResult", (e: any) => {
    onConnectionResult?.({
      endpointId: e.endpointId,
      success: e.success,
      deviceName: e.deviceName,
    });
  });
  listeners.push(sub.remove);
  return sub.remove;
}

export function onMessageReceivedDevice(
  handler: MessageReceivedHandler
): () => void {
  if (!SUPPORTED) return () => {};
  onMessageReceived = handler;
  const sub = (emitter as any).addListener(
    "onMessageReceived",
    (e: any) => {
      onMessageReceived?.({
        endpointId: e.endpointId,
        message: e.message,
      });
    }
  );
  listeners.push(sub.remove);
  return sub.remove;
}

export function onConnectionClosedDevice(
  handler: ConnectionClosedHandler
): () => void {
  if (!SUPPORTED) return () => {};
  onConnectionClosed = handler;
  const sub = (emitter as any).addListener("onConnectionClosed", (e: any) => {
    onConnectionClosed?.(e.endpointId);
  });
  listeners.push(sub.remove);
  return sub.remove;
}

export function onBluetoothError(handler: ErrorHandler): () => void {
  if (!SUPPORTED) return () => {};
  onError = handler;
  const sub = (emitter as any).addListener("onError", (e: any) => {
    onError?.({
      code: e.code,
      message: e.message,
    });
  });
  listeners.push(sub.remove);
  return sub.remove;
}

export function removeAllListeners(): void {
  for (const remove of listeners) {
    remove();
  }
  listeners = [];
}
