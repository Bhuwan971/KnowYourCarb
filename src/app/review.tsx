import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '../state/AppProvider';
import { MealEditor } from '../components/MealEditor';
import { Button, Type } from '../components/ui';
import { Wordmark } from '../components/Shell';
import { colors as c } from '../lib/theme';

export default function ReviewScreen() {
  const { draft } = useApp();
  if (!draft)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: 30,
          gap: 14,
          backgroundColor: c.bg,
        }}
      >
        <Wordmark size={40} />
        <Type kind="title" style={{ textAlign: 'center', marginTop: 8 }}>
          Nothing to review
        </Type>
        <Type kind="small" style={{ textAlign: 'center', maxWidth: 300 }}>
          That unsaved meal is no longer here. Start a new one from Today.
        </Type>
        <Button
          label="Back to Today"
          onPress={() => router.replace('/')}
          style={{ marginTop: 10 }}
        />
      </View>
    );
  return <MealEditor initial={draft} key={draft.id} />;
}
