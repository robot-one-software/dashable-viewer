
'use client';

import { create } from 'zustand';
import type { UserWeatherSettings, WeatherLocation, ForecastApiResponseData, WeatherIconSet } from '@/types/weather';
import { db } from '@/lib/firebase';
import { doc, setDoc, getDoc, serverTimestamp, deleteDoc, type Timestamp } from 'firebase/firestore';
import { toast } from '@/hooks/use-toast';
import { debounce } from '@/lib/utils';
import { format } from 'date-fns';
import { toDate } from 'date-fns-tz';
import { v4 as uuidv4 } from 'uuid';

const USERS_COLLECTION_NAME = 'users';
const WEATHER_SETTINGS_SUBCOLLECTION_NAME = 'weatherSettings';
const GLOBAL_WEATHER_SETTINGS_DOC_ID = 'global';
const LOCATION_WEATHER_DATA_SUBCOLLECTION_NAME = 'locationWeatherData';

const DEFAULT_REFRESH_INTERVAL_MINUTES = 30;

interface FetchedWeatherDataEntry {
  data: ForecastApiResponseData | null;
  timestamp: number | null; // Unix milliseconds
  error?: string;
}

interface WeatherState {
  userWeatherSettings: UserWeatherSettings | null;
  fetchedWeatherData: Record<string, FetchedWeatherDataEntry>;
  isLoadingSettings: boolean;
  isLoadingData: Record<string, boolean>;
  currentUserId: string | null;

  _triggerSettingsSave: () => void;

  loadUserWeatherSettings: (userId: string | null) => Promise<void>; // Allow null for logout
  addWeatherLocation: (newLocation: Omit<WeatherLocation, 'id'>) => Promise<WeatherLocation | null>;
  removeWeatherLocation: (locationId: string) => Promise<void>;
  updateWeatherLocationCustomName: (locationId: string, newCustomName: string) => Promise<void>;
  setWeatherRefreshInterval: (interval: number) => Promise<void>;

  // Icon Set Management
  addWeatherIconSet: (name: string) => Promise<WeatherIconSet | null>;
  removeWeatherIconSet: (setId: string) => Promise<void>;
  updateWeatherIconSet: (setId: string, newName: string, newMappings: Record<number, { day?: string, night?: string }>, newBaseUrl?: string, newFileExtension?: string) => Promise<void>;


  fetchWeatherDataForLocation: (location: WeatherLocation, unit?: 'celsius' | 'fahrenheit', forceRefresh?: boolean) => Promise<void>;
  fetchAllWeatherDataForAllLocations: (forceRefresh?: boolean) => Promise<void>;
  _clearFetchedWeatherData: (locationId?: string) => void;
}

const actualSaveWeatherSettings = async (userId: string, settings: UserWeatherSettings) => {
  if (!userId) {
    toast({ title: "Error", description: "User ID not available for saving weather settings.", variant: "destructive" });
    return;
  }
  const settingsDocRef = doc(db, USERS_COLLECTION_NAME, userId, WEATHER_SETTINGS_SUBCOLLECTION_NAME, GLOBAL_WEATHER_SETTINGS_DOC_ID);
  try {
    await setDoc(settingsDocRef, { ...settings, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    console.error("Error saving weather settings to Firestore:", error);
    toast({ title: "Save Error", description: `Failed to save weather settings: ${(error as Error).message}`, variant: "destructive" });
  }
};

const debouncedSaveSettings = debounce(async (getFn: () => WeatherState) => {
  const { currentUserId, userWeatherSettings } = getFn();
  if (currentUserId && userWeatherSettings) {
    await actualSaveWeatherSettings(currentUserId, userWeatherSettings);
  }
}, 1500);

let weatherRefreshTimer: NodeJS.Timeout | null = null;

const setupWeatherRefreshTimer = () => {
  if (weatherRefreshTimer) {
    clearInterval(weatherRefreshTimer);
    weatherRefreshTimer = null;
    console.log('[WeatherStore] Cleared existing weather refresh timer.');
  }

  const { currentUserId, userWeatherSettings } = useWeatherStore.getState();
  const refreshIntervalMinutes = userWeatherSettings?.refreshIntervalMinutes;

  if (currentUserId && refreshIntervalMinutes && refreshIntervalMinutes > 0) {
    console.log(`[WeatherStore] Setting up weather refresh timer for user ${currentUserId} every ${refreshIntervalMinutes} minutes.`);
    weatherRefreshTimer = setInterval(() => {
      console.log(`[WeatherStore] Automatic refresh interval triggered for user ${currentUserId}.`);
      useWeatherStore.getState().fetchAllWeatherDataForAllLocations(false);
    }, refreshIntervalMinutes * 60 * 1000);
  } else {
    console.log('[WeatherStore] Not setting up weather refresh timer. Conditions not met. UserID:', currentUserId, 'Interval:', refreshIntervalMinutes);
  }
};


export const useWeatherStore = create<WeatherState>((set, get) => ({
  userWeatherSettings: null,
  fetchedWeatherData: {},
  isLoadingSettings: true,
  isLoadingData: {},
  currentUserId: null,

  _triggerSettingsSave: () => {
    debouncedSaveSettings(get);
  },

  loadUserWeatherSettings: async (userId) => {
    if (!userId) { // Handle logout or no user
      console.log('[WeatherStore] loadUserWeatherSettings called with no userId. Clearing state.');
      set({
        userWeatherSettings: null,
        fetchedWeatherData: {},
        isLoadingSettings: false,
        isLoadingData: {},
        currentUserId: null,
      });
      setupWeatherRefreshTimer(); // This will clear any existing timer
      return;
    }

    const currentState = get();

    if (currentState.isLoadingSettings && currentState.currentUserId === userId) {
      console.log('[WeatherStore] Settings load already in progress for user. Skipping re-entrant call.');
      return;
    }

    if (currentState.currentUserId === userId && currentState.userWeatherSettings && !currentState.isLoadingSettings) {
      console.log('[WeatherStore] Settings already loaded for user. Skipping reload.');
      return;
    }

    set({ isLoadingSettings: true, currentUserId: userId, userWeatherSettings: null, fetchedWeatherData: {} });

    const settingsDocRef = doc(db, USERS_COLLECTION_NAME, userId, WEATHER_SETTINGS_SUBCOLLECTION_NAME, GLOBAL_WEATHER_SETTINGS_DOC_ID);
    try {
      const docSnap = await getDoc(settingsDocRef);
      let currentSettings: UserWeatherSettings;

      if (docSnap.exists()) {
        currentSettings = docSnap.data() as UserWeatherSettings;
      } else {
        currentSettings = {
          locations: [],
          refreshIntervalMinutes: DEFAULT_REFRESH_INTERVAL_MINUTES,
          weatherIconSets: [], // Initialize icon sets
        };
        await actualSaveWeatherSettings(userId, currentSettings);
      }
      set({ userWeatherSettings: currentSettings });

      const initialFetchedData: Record<string, FetchedWeatherDataEntry> = {};
      if (currentSettings.locations && currentSettings.locations.length > 0) {
        for (const location of currentSettings.locations) {
          try {
            const weatherDataDocRef = doc(db, USERS_COLLECTION_NAME, userId, WEATHER_SETTINGS_SUBCOLLECTION_NAME, GLOBAL_WEATHER_SETTINGS_DOC_ID, LOCATION_WEATHER_DATA_SUBCOLLECTION_NAME, location.id);
            const weatherDataSnap = await getDoc(weatherDataDocRef);
            if (weatherDataSnap.exists()) {
              const firestoreData = weatherDataSnap.data() as { data: ForecastApiResponseData; timestamp: Timestamp };
              initialFetchedData[location.id] = {
                data: firestoreData.data,
                timestamp: firestoreData.timestamp.toMillis(),
              };
            } else {
              initialFetchedData[location.id] = { data: null, timestamp: null };
            }
          } catch (locError) {
            initialFetchedData[location.id] = { data: null, timestamp: null, error: (locError as Error).message };
          }
        }
      }
      set({ fetchedWeatherData: initialFetchedData, isLoadingSettings: false });

      setupWeatherRefreshTimer(); // Setup timer AFTER settings are loaded/initialized
      get().fetchAllWeatherDataForAllLocations(false); // Initial fetch for all locations

    } catch (error) {
      console.error("Error loading weather settings:", error);
      toast({ title: "Load Error", description: `Failed to load weather settings: ${(error as Error).message}`, variant: "destructive" });
      set({ isLoadingSettings: false });
    }
  },

  addWeatherLocation: async (newLocationData) => {
    const { currentUserId } = get();
    if (!currentUserId) {
      toast({ title: "Error", description: "Cannot add location: User not identified.", variant: "destructive" });
      return null;
    }
    const newId = `weatherloc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const locationToAdd: WeatherLocation = { ...newLocationData, id: newId };

    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedLocations = [...state.userWeatherSettings.locations, locationToAdd];
      return { userWeatherSettings: { ...state.userWeatherSettings, locations: updatedLocations } };
    });
    get()._triggerSettingsSave();
    await get().fetchWeatherDataForLocation(locationToAdd, 'celsius', true);
    return locationToAdd;
  },

  removeWeatherLocation: async (locationId) => {
    const { currentUserId } = get();
    if (!currentUserId) {
      toast({ title: "Error", description: "Cannot remove location: User not identified.", variant: "destructive" });
      return;
    }
    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedLocations = state.userWeatherSettings.locations.filter(loc => loc.id !== locationId);
      const updatedIsLoadingData = { ...state.isLoadingData };
      delete updatedIsLoadingData[locationId];
      return {
        userWeatherSettings: { ...state.userWeatherSettings, locations: updatedLocations },
        isLoadingData: updatedIsLoadingData
      };
    });
    get()._triggerSettingsSave();
    get()._clearFetchedWeatherData(locationId);

    try {
      const weatherDataDocRef = doc(db, USERS_COLLECTION_NAME, currentUserId, WEATHER_SETTINGS_SUBCOLLECTION_NAME, GLOBAL_WEATHER_SETTINGS_DOC_ID, LOCATION_WEATHER_DATA_SUBCOLLECTION_NAME, locationId);
      await deleteDoc(weatherDataDocRef);
    } catch (error) {
      console.error(`Error deleting cached weather data for ${locationId}:`, error);
      toast({ title: "Cache Error", description: "Could not clear weather data from database.", variant: "destructive" });
    }
  },

  updateWeatherLocationCustomName: async (locationId, newCustomName) => {
    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedLocations = state.userWeatherSettings.locations.map(loc =>
        loc.id === locationId ? { ...loc, customName: newCustomName } : loc
      );
      return { userWeatherSettings: { ...state.userWeatherSettings, locations: updatedLocations } };
    });
    get()._triggerSettingsSave();
  },

  setWeatherRefreshInterval: async (interval) => {
    set(state => {
      if (!state.userWeatherSettings) return {};
      return { userWeatherSettings: { ...state.userWeatherSettings, refreshIntervalMinutes: interval } };
    });
    get()._triggerSettingsSave();
    setupWeatherRefreshTimer(); // Re-evaluate timer with new interval
  },

  addWeatherIconSet: async (name) => {
    const newSet: WeatherIconSet = {
      id: uuidv4(),
      name,
      baseUrl: '',
      mappings: {},
    };
    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedIconSets = [...(state.userWeatherSettings.weatherIconSets || []), newSet];
      return { userWeatherSettings: { ...state.userWeatherSettings, weatherIconSets: updatedIconSets } };
    });
    get()._triggerSettingsSave();
    return newSet;
  },

  removeWeatherIconSet: async (setId) => {
    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedIconSets = (state.userWeatherSettings.weatherIconSets || []).filter(set => set.id !== setId);
      return { userWeatherSettings: { ...state.userWeatherSettings, weatherIconSets: updatedIconSets } };
    });
    get()._triggerSettingsSave();
  },

  updateWeatherIconSet: async (setId, newName, newMappings, newBaseUrl, newFileExtension) => {
    set(state => {
      if (!state.userWeatherSettings) return {};
      const updatedIconSets = (state.userWeatherSettings.weatherIconSets || []).map(set =>
        set.id === setId ? { ...set, name: newName, mappings: newMappings, baseUrl: newBaseUrl, fileExtension: newFileExtension } : set
      );
      return { userWeatherSettings: { ...state.userWeatherSettings, weatherIconSets: updatedIconSets } };
    });
    get()._triggerSettingsSave();
  },

  fetchWeatherDataForLocation: async (location, unit = 'celsius', forceRefresh = false) => {
    const { currentUserId } = get();
    if (!currentUserId) {
      console.warn("fetchWeatherDataForLocation: No currentUserId, skipping fetch.");
      return;
    }

    const existingEntry = get().fetchedWeatherData[location.id];
    const refreshIntervalMs = (get().userWeatherSettings?.refreshIntervalMinutes || DEFAULT_REFRESH_INTERVAL_MINUTES) * 60 * 1000;

    let isDataStaleByContent = false;
    if (existingEntry?.data?.daily?.time?.[0] && existingEntry.data.timezone) {
      const forecastDateStringApi = existingEntry.data.daily.time[0];
      const nowInForecastTimezone = toDate(new Date(), { timeZone: existingEntry.data.timezone });
      const todayDateStringInForecastTimezone = format(nowInForecastTimezone, 'yyyy-MM-dd');
      if (forecastDateStringApi < todayDateStringInForecastTimezone) {
        isDataStaleByContent = true;
        console.log(`[WeatherStore] Data for ${location.customName} is STALE by content. Cached API date: ${forecastDateStringApi}, Today in forecast's TZ: ${todayDateStringInForecastTimezone}`);
      }
    }

    if (!forceRefresh && !isDataStaleByContent && existingEntry?.data && existingEntry?.timestamp && (Date.now() - existingEntry.timestamp < refreshIntervalMs)) {
      console.log(`[WeatherStore] Data for ${location.customName} is fresh (timestamp/content). Skipping fetch.`);
      return;
    }
    console.log(`[WeatherStore] Proceeding to fetch for ${location.customName}. Force: ${forceRefresh}, StaleContent: ${isDataStaleByContent}, StaleTimestamp: ${!existingEntry?.timestamp || (Date.now() - (existingEntry?.timestamp || 0) >= refreshIntervalMs)}`);

    set(state => ({ isLoadingData: { ...state.isLoadingData, [location.id]: true } }));
    try {
      const dailyParams = "weathercode,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,windspeed_10m_max,winddirection_10m_dominant";
      const hourlyParams = "temperature_2m,weathercode,is_day";
      const currentParams = "temperature_2m,apparent_temperature,weathercode,is_day,windspeed_10m,winddirection_10m";
      const apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&daily=${dailyParams}&hourly=${hourlyParams}&current=${currentParams}&temperature_unit=celsius&windspeed_unit=ms&timezone=auto&forecast_days=16`;

      const response = await fetch(apiUrl);
      if (!response.ok) {
        throw new Error(`Weather API request failed for ${location.customName}: ${response.status}`);
      }
      const apiData: ForecastApiResponseData = await response.json();

      set(state => ({
        fetchedWeatherData: {
          ...state.fetchedWeatherData,
          [location.id]: { data: apiData, timestamp: Date.now(), error: undefined }
        },
        isLoadingData: { ...state.isLoadingData, [location.id]: false }
      }));

      const weatherDataDocRef = doc(db, USERS_COLLECTION_NAME, currentUserId, WEATHER_SETTINGS_SUBCOLLECTION_NAME, GLOBAL_WEATHER_SETTINGS_DOC_ID, LOCATION_WEATHER_DATA_SUBCOLLECTION_NAME, location.id);
      await setDoc(weatherDataDocRef, { data: apiData, timestamp: serverTimestamp() }, { merge: true });

    } catch (error) {
      console.error(`Error fetching weather data for ${location.customName}:`, error);
      toast({ title: "Weather API Error", description: `Could not fetch data for ${location.customName}.`, variant: "destructive" });
      set(state => ({
        fetchedWeatherData: {
          ...state.fetchedWeatherData,
          [location.id]: { data: null, timestamp: Date.now(), error: (error as Error).message }
        },
        isLoadingData: { ...state.isLoadingData, [location.id]: false }
      }));
    }
  },

  fetchAllWeatherDataForAllLocations: async (forceRefresh = false) => {
    const { currentUserId, userWeatherSettings } = get();
    if (!currentUserId || !userWeatherSettings) {
      console.log('[WeatherStore] fetchAllWeatherDataForAllLocations: No user or settings, skipping.');
      return;
    }
    const locations = userWeatherSettings.locations || [];
    console.log(`[WeatherStore] fetchAllWeatherDataForAllLocations called for ${locations.length} locations. Force refresh: ${forceRefresh}`);
    for (const location of locations) {
      await get().fetchWeatherDataForLocation(location, 'celsius', forceRefresh);
    }
  },

  _clearFetchedWeatherData: (locationId?: string) => {
    set(state => {
      if (locationId) {
        const updatedData = { ...state.fetchedWeatherData };
        delete updatedData[locationId];
        return { fetchedWeatherData: updatedData };
      }
      return { fetchedWeatherData: {} };
    });
  },
}));

useWeatherStore.subscribe((state, prevState) => {
  const newUser = state.currentUserId;
  const oldUser = prevState.currentUserId;
  const newInterval = state.userWeatherSettings?.refreshIntervalMinutes;
  const oldInterval = prevState.userWeatherSettings?.refreshIntervalMinutes;

  if (newUser !== oldUser || (newUser && newInterval !== oldInterval)) {
    console.log('[WeatherStore] Subscription: UserID or refresh interval changed, re-evaluating timer setup.');
    setupWeatherRefreshTimer();
  }
});

