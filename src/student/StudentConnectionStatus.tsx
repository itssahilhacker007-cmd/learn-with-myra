import React from 'react';
import type { ConnectionState } from './api/studentConnection';

const messages = {
  connecting: 'Connecting to the student backend…',
  connected: 'Student application connected. Synthetic security smoke check passed.',
  unavailable: 'Student backend access is unavailable.',
};

export function StudentConnectionStatus({ state }: { state: ConnectionState }) {
  return <p className={'connection ' + state} role="status">{messages[state]}</p>;
}
