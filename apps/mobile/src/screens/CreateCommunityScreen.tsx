import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Switch,
} from 'react-native';
import { useAuth } from '../store/AuthContext';
import { api } from '../services/api';
import SignInPrompt from '../components/SignInPrompt';

export default function CreateCommunityScreen({ navigation }: any) {
  const { user } = useAuth();
  if (!user) {
    return <SignInPrompt title="Create Community" message="Sign in to create a community." />;
  }

  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [rules, setRules] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = 'Name is required';
    else if (name.length < 3 || name.length > 50) newErrors.name = 'Name must be 3-50 characters';
    if (!handle.trim()) newErrors.handle = 'Handle is required';
    else if (!/^[a-z0-9_]{3,30}$/.test(handle)) newErrors.handle = 'Handle must be 3-30 lowercase alphanumeric/underscore';
    if (description.length > 500) newErrors.description = 'Description must be ≤500 characters';
    if (rules.length > 2000) newErrors.rules = 'Rules must be ≤2000 characters';
    if (category.length > 50) newErrors.category = 'Category must be ≤50 characters';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleCreate = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      const community = await api.createCommunity({
        name: name.trim(),
        handle: handle.trim(),
        description: description.trim() || undefined,
        isPrivate,
        rules: rules.trim() || undefined,
        category: category.trim() || undefined,
      });
      Alert.alert('Success', `Community "${community.name}" created!`);
      navigation.navigate('Detail', { communityId: community.id });
    } catch (error: any) {
      if (error.status === 409) {
        setErrors({ handle: 'This handle is already taken' });
      } else {
        Alert.alert('Error', error.message || 'Failed to create community');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Basic Info</Text>
      <View style={styles.field}>
        <Text style={styles.label}>Name *</Text>
        <TextInput
          style={[styles.input, errors.name && styles.inputError]}
          value={name}
          onChangeText={setName}
          placeholder="My Community"
          maxLength={50}
          autoCapitalize="words"
        />
        {errors.name && <Text style={styles.errorText}>{errors.name}</Text>}
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Handle *</Text>
        <TextInput
          style={[styles.input, errors.handle && styles.inputError]}
          value={handle}
          onChangeText={setHandle}
          placeholder="my_community"
          maxLength={30}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {errors.handle && <Text style={styles.errorText}>{errors.handle}</Text>}
        <Text style={styles.helpText}>r/handle - lowercase, numbers, underscores only</Text>
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={description}
          onChangeText={setDescription}
          placeholder="What is this community about?"
          maxLength={500}
          multiline
        />
        {errors.description && <Text style={styles.errorText}>{errors.description}</Text>}
        <Text style={styles.charCount}>{description.length}/500</Text>
      </View>

      <Text style={styles.sectionTitle}>Settings</Text>
      <View style={styles.toggleRow}>
        <View>
          <Text style={styles.label}>Private Community</Text>
          <Text style={styles.helpText}>Requires approval to join</Text>
        </View>
        <Switch value={isPrivate} onValueChange={setIsPrivate} />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Rules</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={rules}
          onChangeText={setRules}
          placeholder="Community rules (optional)"
          maxLength={2000}
          multiline
        />
        {errors.rules && <Text style={styles.errorText}>{errors.rules}</Text>}
        <Text style={styles.charCount}>{rules.length}/2000</Text>
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Category</Text>
        <TextInput
          style={[styles.input, errors.category && styles.inputError]}
          value={category}
          onChangeText={setCategory}
          placeholder="e.g., Technology, Gaming, Sports"
          maxLength={50}
          autoCapitalize="words"
        />
        {errors.category && <Text style={styles.errorText}>{errors.category}</Text>}
      </View>

      <TouchableOpacity style={[styles.createButton, loading && styles.buttonDisabled]} onPress={handleCreate} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.createButtonText}>Create Community</Text>}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, paddingBottom: 40 },
  sectionTitle: { fontSize: 18, fontWeight: '600', color: '#000', marginTop: 24, marginBottom: 16 },
  field: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '500', color: '#000', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  inputError: { borderColor: '#FF3B30' },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  errorText: { color: '#FF3B30', fontSize: 12, marginTop: 4 },
  helpText: { fontSize: 12, color: '#999', marginTop: 2 },
  charCount: { fontSize: 12, color: '#999', textAlign: 'right', marginTop: 4 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderColor: '#F0F0F0' },
  createButton: { backgroundColor: '#007AFF', paddingVertical: 16, borderRadius: 8, alignItems: 'center', marginTop: 24 },
  buttonDisabled: { opacity: 0.6 },
  createButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});