import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Type } from '../components/ui';
import { Wordmark } from '../components/Shell';
import { colors as c } from '../lib/theme';

export default function NotFound() {
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: 30,
        backgroundColor: c.bg,
      }}
    >
      <Wordmark size={40} />
      <Type kind="title" style={{ marginTop: 8 }}>
        Nothing on this page
      </Type>
      <Type kind="small" style={{ textAlign: 'center' }}>
        That link doesn’t lead anywhere. Your journal is right where you left it.
      </Type>
      <Button label="Back to Today" onPress={() => router.replace('/')} style={{ marginTop: 10 }} />
    </View>
  );
}
