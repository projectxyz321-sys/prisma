export interface BluetoothDevice {
  id: string;
  name: string;
}

export interface BluetoothConnection {
  endpointId: string;
  deviceName: string;
  connected: boolean;
}

export interface BluetoothMessage {
  id: string;
  endpointId: string;
  content: string;
  sender: "me" | "them";
  timestamp: number;
  status: "sending" | "sent" | "delivered" | "failed";
}

export type BluetoothState =
  | "idle"
  | "advertising"
  | "discovering"
  | "advertising_and_discovering"
  | "error";

export interface BluetoothError {
  code: string;
  message: string;
}
