package com.chattingapplication.mobile.bluetooth

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NearbyConnectionsModule : Module() {

  private lateinit var context: Context
  private lateinit var connectionsClient: ConnectionsClient

  override fun onCreate(appContext: AppContext) {
    super.onCreate(appContext)
    context = appContext.applicationContext
  }

  private val strategy = Strategy.P2P_STAR
  private val SERVICE_ID = "com.chattingapplication.mobile.bluetooth"

  private var isAdvertising = false
  private var isDiscovering = false
  private var localAlias = "Anonymous"
  private val discoveredDevices = mutableMapOf<String, String>()
  private val connectedEndpoints = mutableSetOf<String>()
  private val payloadCallbacks = mutableMapOf<String, PayloadCallback>()

  private fun emitEvent(name: String, body: Map<String, Any?>) {
    appContext.eventEmitter(this)?.emit(name, body)
  }

  private fun makePayloadCallback(endpointId: String): PayloadCallback {
    return object : PayloadCallback() {
      override fun onPayloadReceived(endpointId: String, payload: Payload) {
        val bytes = payload.asBytes() ?: return
        val message = String(bytes)
        emitEvent("onMessageReceived", buildMap {
          put("endpointId", endpointId)
          put("message", message)
        })
      }

      override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
        // No-op
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NearbyConnections")

    AsyncFunction("startAdvertising") { alias: String?, promise: Promise ->
      localAlias = alias ?: "Anonymous"
      try {
        if (isAdvertising) {
          promise.resolve(null)
          return@AsyncFunction null
        }
        connectionsClient = Nearby.getConnectionsClient(context)
        val options = AdvertisingOptions.Builder().setStrategy(strategy).build()
        val callback = object : ConnectionLifecycleCallback() {
          override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
            connectedEndpoints.add(endpointId)
            val deviceName = info.endpointName
            discoveredDevices[endpointId] = deviceName
            val cb = makePayloadCallback(endpointId)
            payloadCallbacks[endpointId] = cb
            connectionsClient.acceptConnection(endpointId, cb)
            emitEvent("onConnectionInitiated", buildMap {
              put("endpointId", endpointId)
              put("deviceName", deviceName)
            })
          }
          override fun onConnectionResult(endpointId: String, resolution: ConnectionResolution) {
            if (resolution.status.isSuccess) {
              emitEvent("onConnectionResult", buildMap {
                put("endpointId", endpointId)
                put("success", true)
                put("deviceName", discoveredDevices[endpointId] ?: endpointId)
              })
            } else {
              connectedEndpoints.remove(endpointId)
              emitEvent("onConnectionResult", buildMap {
                put("endpointId", endpointId)
                put("success", false)
              })
            }
          }
          override fun onDisconnected(endpointId: String) {
            connectedEndpoints.remove(endpointId)
            discoveredDevices.remove(endpointId)
            payloadCallbacks.remove(endpointId)
            emitEvent("onConnectionClosed", buildMap { put("endpointId", endpointId) })
          }
          override fun onBandwidthChanged(endpointId: String, info: com.google.android.gms.nearby.connection.BandwidthInfo) {
            // No-op
          }
        }
        connectionsClient.startAdvertising(localAlias, SERVICE_ID, callback, options)
        isAdvertising = true
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("ADVERTISE_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("stopAdvertising") { promise: Promise ->
      try {
        if (isAdvertising) {
          connectionsClient.stopAdvertising()
          isAdvertising = false
        }
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("STOP_ADVERTISE_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("startDiscovery") { alias: String?, promise: Promise ->
      try {
        if (isDiscovering) {
          promise.resolve(null)
          return@AsyncFunction null
        }
        connectionsClient = Nearby.getConnectionsClient(context)
        val options = DiscoveryOptions.Builder().setStrategy(strategy).build()
        val callback = object : EndpointDiscoveryCallback() {
          override fun onEndpointFound(endpointId: String, endpointInfo: DiscoveredEndpointInfo) {
            discoveredDevices[endpointId] = endpointInfo.endpointName
            emitEvent("onDeviceFound", buildMap {
              put("endpointId", endpointId)
              put("deviceName", endpointInfo.endpointName)
              put("serviceName", SERVICE_ID)
            })
          }
          override fun onEndpointLost(endpointId: String) {
            discoveredDevices.remove(endpointId)
            emitEvent("onDeviceLost", buildMap { put("endpointId", endpointId) })
          }
        }
        connectionsClient.startDiscovery(SERVICE_ID, callback, options)
        isDiscovering = true
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("DISCOVERY_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("stopDiscovery") { promise: Promise ->
      try {
        if (isDiscovering) {
          connectionsClient.stopDiscovery()
          isDiscovering = false
        }
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("STOP_DISCOVERY_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("requestConnection") { endpointId: String, alias: String?, promise: Promise ->
      try {
        connectionsClient = Nearby.getConnectionsClient(context)
        val options = com.google.android.gms.nearby.connection.ConnectionOptions.Builder().build()
        val callback = object : ConnectionLifecycleCallback() {
          override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
            // No-op on requester side
          }
          override fun onConnectionResult(endpointId: String, resolution: ConnectionResolution) {
            if (resolution.status.isSuccess) {
              connectedEndpoints.add(endpointId)
              val cb = makePayloadCallback(endpointId)
              payloadCallbacks[endpointId] = cb
              connectionsClient.acceptConnection(endpointId, cb)
              emitEvent("onConnectionInitiated", buildMap {
                put("endpointId", endpointId)
                put("deviceName", alias ?: "Unknown")
              })
              emitEvent("onConnectionResult", buildMap {
                put("endpointId", endpointId)
                put("success", true)
                put("deviceName", alias ?: "Unknown")
              })
            } else {
              emitEvent("onConnectionResult", buildMap {
                put("endpointId", endpointId)
                put("success", false)
              })
            }
          }
          override fun onDisconnected(endpointId: String) {
            connectedEndpoints.remove(endpointId)
            payloadCallbacks.remove(endpointId)
            emitEvent("onConnectionClosed", buildMap { put("endpointId", endpointId) })
          }
          override fun onBandwidthChanged(endpointId: String, info: com.google.android.gms.nearby.connection.BandwidthInfo) {
            // No-op
          }
        }
        connectionsClient.requestConnection(localAlias, endpointId, callback, options)
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("CONNECT_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("acceptConnection") { endpointId: String, promise: Promise ->
      try {
        connectionsClient = Nearby.getConnectionsClient(context)
        val cb = makePayloadCallback(endpointId)
        payloadCallbacks[endpointId] = cb
        connectionsClient.acceptConnection(endpointId, cb)
        connectedEndpoints.add(endpointId)
        emitEvent("onConnectionResult", buildMap {
          put("endpointId", endpointId)
          put("success", true)
          put("deviceName", discoveredDevices[endpointId] ?: endpointId)
        })
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("ACCEPT_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("rejectConnection") { endpointId: String, promise: Promise ->
      try {
        connectionsClient = Nearby.getConnectionsClient(context)
        connectionsClient.rejectConnection(endpointId)
        emitEvent("onConnectionResult", buildMap {
          put("endpointId", endpointId)
          put("success", false)
        })
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("REJECT_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("sendMessage") { endpointId: String, message: String, promise: Promise ->
      try {
        connectionsClient = Nearby.getConnectionsClient(context)
        val payload = Payload.fromBytes(message.toByteArray())
        connectionsClient.sendPayload(endpointId, payload)
        promise.resolve(true)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("SEND_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("disconnect") { endpointId: String, promise: Promise ->
      try {
        connectionsClient = Nearby.getConnectionsClient(context)
        connectionsClient.disconnectFromEndpoint(endpointId)
        connectedEndpoints.remove(endpointId)
        discoveredDevices.remove(endpointId)
        payloadCallbacks.remove(endpointId)
        emitEvent("onConnectionClosed", buildMap { put("endpointId", endpointId) })
        promise.resolve(null)
        return@AsyncFunction null
      } catch (e: Exception) {
        promise.reject("DISCONNECT_ERROR", e.message ?: "Error", null)
        return@AsyncFunction null
      }
    }

    AsyncFunction("getDiscoveredDevices") { promise: Promise ->
      val result = mutableListOf<Map<String, Any?>>()
      for ((id, alias) in discoveredDevices.entries) {
        result.add(buildMap { put("endpointId", id); put("deviceName", alias) })
      }
      promise.resolve(result)
      return@AsyncFunction null
    }

    AsyncFunction("getConnectedEndpoints") { promise: Promise ->
      promise.resolve(connectedEndpoints.toList())
      return@AsyncFunction null
    }

    AsyncFunction("hasBluetoothPermissions") { promise: Promise ->
      val perms = listOf(
        Manifest.permission.BLUETOOTH_CONNECT,
        Manifest.permission.BLUETOOTH_SCAN
      )
      val granted = perms.all { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }
      promise.resolve(granted)
      return@AsyncFunction null
    }

    AsyncFunction("requestBluetoothPermissions") { promise: Promise ->
      promise.resolve(true)
      return@AsyncFunction null
    }
  }
}
