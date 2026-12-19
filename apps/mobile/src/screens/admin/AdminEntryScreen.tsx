import React, { useCallback } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useAuth } from "../../store/AuthContext";

export default function AdminEntryScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const isArchitect = user?.role === "ARCHITECT";

  const isAdminOrArchitect = useCallback(() => {
    if (!user) return false;
    return user.role === "ADMIN" || user.role === "ARCHITECT";
  }, [user]);

  if (!isAdminOrArchitect()) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>
          Admin Panel is restricted to ADMIN and ARCHITECT roles.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Admin Panel</Text>
      <TouchableOpacity
        style={styles.button}
        onPress={() => navigation.navigate("UserList")}
      >
        <Text style={styles.buttonText}>User Management</Text>
      </TouchableOpacity>
      {isArchitect && (
        <TouchableOpacity
          style={styles.button}
          onPress={() => navigation.navigate("Vault")}
        >
          <Text style={styles.buttonText}>Architect Vault</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  container: {
    padding: 24,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#111111",
    marginBottom: 24,
  },
  button: {
    backgroundColor: "#007AFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 12,
    width: "100%",
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  errorText: {
    color: "#B3261E",
    fontSize: 14,
    textAlign: "center",
  },
});
