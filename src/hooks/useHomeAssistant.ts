
'use client';

import { useEffect, useMemo } from 'react';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { useAuth } from '@/contexts/AuthContext';

export function useHomeAssistant() {
  const { currentUser } = useAuth();

  // Select actions once. This reference is stable and safe for dependencies.
  const actions = useHaConnectionStore(state => state.actions);

  // Select state in a separate hook. This component will only re-render when these state values change.
  const {
    definedHaConfigs,
    activeConnections,
    storagePreference,
    isLoadingGlobalPreference,
    isLoadingGlobalConfigs,
    currentUserId,
  } = useHaConnectionStore(state => ({
    definedHaConfigs: state.definedHaConfigs,
    activeConnections: state.activeConnections,
    storagePreference: state.storagePreference,
    isLoadingGlobalPreference: state.isLoadingGlobalPreference,
    isLoadingGlobalConfigs: state.isLoadingGlobalConfigs,
    currentUserId: state.currentUserId,
  }));

  const { setCurrentUserId } = actions;

  // Sync user ID from auth context to the store
  useEffect(() => {
    if (currentUser?.uid !== currentUserId) {
      setCurrentUserId(currentUser?.uid || null);
    }
  }, [currentUser, currentUserId, setCurrentUserId]);

  // Derived state values are memoized for performance
  const isConnected = useMemo(() => Array.from(activeConnections.values()).some(conn => conn.isConnected), [activeConnections]);
  const isConnecting = useMemo(() => Array.from(activeConnections.values()).some(conn => conn.isConnecting), [activeConnections]);
  const error = useMemo(() => Array.from(activeConnections.values()).find(conn => conn.error)?.error || null, [activeConnections]);

  const activeConnectionDetails = useMemo(() => {
    const primaryConfig = definedHaConfigs.find(c => c.isPrimary && c.isEnabled);
    let primaryActiveConnectionState = primaryConfig ? activeConnections.get(primaryConfig.id) : null;
    if (!primaryActiveConnectionState && (isConnected || isConnecting)) {
      const firstConnectedEntry = Array.from(activeConnections.entries()).find(([, state]) => state.isConnected || state.isConnecting);
      if (firstConnectedEntry) {
        primaryActiveConnectionState = firstConnectedEntry[1];
      }
    }
    return primaryActiveConnectionState?.activeConnectionDetails || null;
  }, [definedHaConfigs, activeConnections, isConnected]);

  // Always include virtual connections so they're visible in all dropdowns
  const allHaConfigs = useMemo(() => {
    const configs = [...definedHaConfigs];
    // Local Device - shows THIS device's sensors
    if (!configs.find(c => c.id === 'local-device')) {
      configs.push({
        id: 'local-device',
        name: 'Local Device',
        url: 'local://device',
        isEnabled: true,
        isPrimary: false,
        attemptAutoconnect: false
      });
    }
    // Global Devices - shows ALL connected devices' sensors
    if (!configs.find(c => c.id === 'global-devices')) {
      configs.push({
        id: 'global-devices',
        name: 'Global Devices',
        url: 'global://devices',
        isEnabled: true,
        isPrimary: false,
        attemptAutoconnect: false
      });
    }
    return configs;
  }, [definedHaConfigs]);


  return {
    definedHaConfigs: allHaConfigs, // Return merged list so Local Device is always visible
    // Only the user's actual, persisted HA connections — no local-device/global-devices
    // pseudo-entries. Use this for settings UIs, empty-state checks, and onboarding gates.
    realHaConfigs: definedHaConfigs,
    activeConnections,
    storagePreference,
    isLoadingGlobalPreference,
    isLoadingGlobalConfigs,
    isConnected,
    isConnecting,
    error,
    activeConnectionDetails,
    actions, // Return the stable actions object
  };
}
