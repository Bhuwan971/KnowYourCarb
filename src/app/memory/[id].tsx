import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/AppProvider';
import { MealEditor } from '../../components/MealEditor';
import { Button, Type } from '../../components/ui';
import { Wordmark } from '../../components/Shell';
import { colors as c } from '../../lib/theme';

export default function MemoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { meals } = useApp();
  const meal = meals.find((m) => m.id === id);
  if (!meal)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          gap: 14,
          padding: 30,
          backgroundColor: c.bg,
        }}
      >
        <Wordmark size={40} />
        <Type kind="title" style={{ textAlign: 'center', marginTop: 8 }}>
          This meal isn’t in your journal.
        </Type>
        <Button
          label="Back to the journal"
          onPress={() => router.replace('/journal')}
          style={{ marginTop: 10 }}
        />
      </View>
    );
  return <MealEditor key={meal.id} initial={meal} existing />;
}
