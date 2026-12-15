import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

interface AvatarProps {
  uri?: string | null;
  name?: string | null;
  size?: number;
  isOnline?: boolean;
  showOnlineDot?: boolean;
}

export default function Avatar({ uri, name, size = 44, isOnline = false, showOnlineDot = false }: AvatarProps) {
  const initials = (name ?? '?')
    .split(' ')
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Image source={{ uri }} style={[styles.image, { width: size, height: size, borderRadius: size / 2 }]} />
      ) : (
        <View style={[styles.fallback, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={[styles.initials, { fontSize: Math.max(12, size * 0.38) }]}>{initials || '?'}</Text>
        </View>
      )}
      {showOnlineDot ? (
        <View
          style={[
            styles.dot,
            {
              backgroundColor: isOnline ? '#34C759' : '#C7C7CC',
              width: Math.max(10, size * 0.28),
              height: Math.max(10, size * 0.28),
              borderRadius: Math.max(5, size * 0.14),
              right: 0,
              bottom: 0,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: '#E5E5EA' },
  fallback: { backgroundColor: '#007AFF', alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#FFFFFF', fontWeight: '700' },
  dot: { position: 'absolute', borderWidth: 2, borderColor: '#FFFFFF' },
});
